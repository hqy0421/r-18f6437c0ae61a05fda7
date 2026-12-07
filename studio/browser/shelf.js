import {visibleProfiles} from "../shelf/library.js";
import {MAX_TRANSFER_BYTES, readTransfer, transferFile} from "../shelf/transfer.js";
import {control, download, node, properties, readableTime, tableBox, textField} from "./dom.js";

const outcomes = {new: "可收录", same: "内容一致，跳过", conflict: "标识相同，内容不同"};

function summarize(list, describe) {
  if (!list.length) {
    return "没有";
  }
  return list.map(describe).join("、");
}

function exportProfiles(profiles, filename) {
  download(transferFile(profiles), "application/json", filename);
}

export class ShelfView {
  constructor(state, root, notify, updated) {
    Object.assign(this, {state, root, notify, updated});
    this.capture = root.querySelector("#capture");
    this.transfer = root.querySelector("#transfer");
    this.filters = root.querySelector("#filters");
    this.preview = root.querySelector("#transfer-preview");
    this.catalog = root.querySelector("#catalog");
    this.details = root.querySelector("#record-detail");
    this.capture.addEventListener("submit", event => this.record(event));
    this.capture.elements.source.addEventListener("change", () => this.setSourceName());
    this.transfer.addEventListener("submit", event => this.reviewFile(event));
    this.transfer.elements.file.addEventListener("change", () => this.cancelPreview());
    this.filters.addEventListener("submit", event => event.preventDefault());
    this.filters.addEventListener("input", () => this.renderCatalog());
    root.querySelector("#refresh").addEventListener("click", () => this.reload());
    root.querySelector("#export-visible").addEventListener("click", () => {
      this.run(() => exportProfiles(this.activeList(), "switchscan-shelf.json"));
    });
    root.querySelector("#export-one").addEventListener("click", () => {
      this.run(() => {
        const selection = this.state.requireSelected();
        exportProfiles([selection], selection.key + ".json");
      });
    });
    root.querySelector("#activate").addEventListener("click", () => this.activate());
    root.querySelector("#capture-changes").addEventListener("click", () => this.pull());
    root.querySelector("#remove").addEventListener("click", () => this.remove());
    this.setSourceName();
  }

  async run(operation) {
    try {
      await operation();
    } catch (error) {
      this.notify(error.message, true);
    }
  }

  reload() {
    this.cancelPreview();
    this.state.refresh();
    this.updated();
    this.notify(this.state.warning || "已重新读取方案架", Boolean(this.state.warning));
  }

  setSourceName() {
    const mode = this.capture.elements.source.value;
    const profile = mode === "trainer" ? this.state.currentPractice().profile : this.state.example;
    this.capture.elements.name.value = profile.name;
  }

  async record(event) {
    event.preventDefault();
    event.submitter.disabled = true;
    await this.run(async () => {
      const source = this.capture.elements.source.value;
      const name = this.capture.elements.name.value;
      await this.state.capture({name, useExample: source === "example"});
      this.cancelPreview();
      this.updated();
      this.notify("已收录 " + name.trim());
    });
    event.submitter.disabled = false;
  }

  activeList() {
    const {query, sort} = this.filters.elements;
    return visibleProfiles(this.state.shelf, query.value, sort.value);
  }

  render() {
    this.renderCatalog();
    this.renderDetails(this.state.selected());
  }

  renderCatalog() {
    const rows = this.activeList();
    this.root.querySelector("#export-visible").hidden = rows.length === 0;
    const list = rows.map(row => {
      const choose = control(row.profile.name, () => {
        this.state.select(row.key);
        this.updated();
        this.root.querySelector("#record-title").scrollIntoView({block: "nearest"});
      });
      choose.setAttribute("aria-pressed", String(this.state.current === row.key));
      return [choose, row.profile.items.length, row.profile.targets.length, readableTime(row.modified)];
    });
    this.catalog.replaceChildren(tableBox(["板面", "项目", "目标", "最近调整"], list,
      "本机方案", "找不到匹配的方案"));
  }

  renderDetails(record) {
    this.details.hidden = !record;
    if (!record) return;
    this.root.querySelector("#record-title").textContent = record.profile.name;
    this.root.querySelector("#record-meta").replaceWith(this.meta(record));
  }

  meta(record) {
    const listing = properties([
      ["模式", record.profile.mode === "rows" ? "按行列" : "按组"],
      ["组名", summarize([...new Set(record.profile.items.map(item => item.group))], label => label)],
      ["已填项目频度", String(record.weights.length)],
      ["带练讲义", record.briefing.title],
      ["调整于", readableTime(record.modified)],
    ]);
    listing.id = "record-meta";
    return listing;
  }

  activate() {
    this.run(() => {
      const profile = this.state.activate();
      this.notify("已将 " + profile.name + " 装入练习器，返回练习后可开始新一轮");
    });
  }

  pull() {
    this.run(async () => {
      const entry = this.state.requireSelected();
      if (!window.confirm("用练习器目前的方案替换“" + entry.profile.name + "”的板面数据？")) return;
      await this.state.takeProfileFromTrainer(entry.key, this.state.shelf.generation);
      this.cancelPreview();
      this.updated();
      this.notify("已更新板面，原有项目的带练资料仍被保留");
    });
  }

  remove() {
    this.run(async () => {
      const entry = this.state.requireSelected();
      if (!window.confirm("从方案架移除“" + entry.profile.name + "”？")) return;
      await this.state.remove(entry.key, this.state.shelf.generation);
      this.cancelPreview();
      this.updated();
      this.notify("已从方案架移除板面");
    });
  }

  cancelPreview() {
    this.preview.replaceChildren();
    this.preview.hidden = true;
    this.selection = null;
  }

  async reviewFile(event) {
    event.preventDefault();
    const file = this.transfer.elements.file.files[0];
    if (!file) return;
    this.cancelPreview();
    event.submitter.disabled = true;
    await this.run(async () => {
      if (file.size > MAX_TRANSFER_BYTES) {
        throw new Error("方案包不能超过 512 KiB");
      }
      const rows = readTransfer(await file.text());
      this.selection = {rows, generation: this.state.shelf.generation, filename: file.name};
      this.renderPreview();
    });
    event.submitter.disabled = false;
  }

  renderPreview() {
    if (!this.selection) return;
    const rows = this.state.preview(this.selection.rows);
    const previewTable = tableBox(["方案名称", "处理结果"],
      rows.map(row => [row.row.profile.name, outcomes[row.kind]]), "导入预览");
    const choose = node("select");
    choose.append(
      new Option("跳过冲突项", "new-only"),
      new Option("冲突项另存为板面副本", "fork"),
    );
    const apply = control("按预览收录", () => this.acceptPreview(choose.value, apply));
    apply.disabled = rows.every(row => row.kind === "same");
    const reset = control("取消预览", () => this.cancelPreview());
    const actions = node("div", undefined, "buttons");
    if (rows.some(row => row.kind === "conflict")) {
      actions.append(textField("标识冲突", choose));
    }
    actions.append(apply, reset);
    this.preview.replaceChildren(node("h2", "预览 " + this.selection.filename), previewTable, actions);
    this.preview.hidden = false;
  }

  async acceptPreview(choice, button) {
    if (!this.selection) return;
    const {rows, generation} = this.selection;
    button.disabled = true;
    await this.run(async () => {
      const added = await this.state.receive(rows, choice, generation);
      this.transfer.reset();
      this.cancelPreview();
      this.updated();
      this.notify(added.length ? "已收录 " + added.length + " 个板面" : "没有新的板面需要收录");
    });
    button.disabled = false;
  }
}

