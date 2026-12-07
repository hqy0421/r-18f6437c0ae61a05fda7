import {accessCSV} from "../handout/export.js";
import {physicalCaption} from "../plan/grid.js";
import {millis, PlanningSession} from "../workshop/planning.js";
import {boardBox, download, node, properties, tableBox} from "./dom.js";

import {RehearsalView} from "./rehearsal.js";

const modeLabel = mode => mode === "rows" ? "按行列" : "按组";

function summaryCard(label, value) {
  const card = node("article");
  card.append(node("span", label), node("strong", value));
  return card;
}

function warnings(layout) {
  const list = node("ul");
  if (layout.rowGaps.length) {
    list.append(node("li", "整行留空：" + layout.rowGaps.join("、")));
  }
  if (layout.columnGaps.length) {
    list.append(node("li", "整列留空：" + layout.columnGaps.join("、")));
  }
  for (const duplicates of layout.duplicateLabels) {
    const at = duplicates.map(item => item.id + "（" + physicalCaption(item) + "）");
    list.append(node("li", "同名项目“" + duplicates[0].label + "”：" + at.join("、")));
  }
  if (!list.children.length) {
    return node("p", "未发现整行、整列留空或同名项目。", "empty");
  }
  return list;
}

function methodRow(method, title) {
  return [title, method.plan.length, millis(method.weighted), millis(method.worst), millis(method.total)];
}

function accessSamples(pair) {
  const headers = ["扫描方式", "根层分支", "加权平均", "最长轮候", "目标全程"];
  return tableBox(headers, [
    methodRow(pair.current, "当前 · " + modeLabel(pair.currentMode)),
    methodRow(pair.alternate, "另一方式 · " + modeLabel(pair.otherMode)),
  ], "扫描方式对照");
}

function deltaText(delta) {
  if (delta === 0) return "相同";
  return delta > 0 ? "多 " + millis(delta) : "少 " + millis(-delta);
}

function changesTable(pair) {
  return tableBox(["项目", "当前分支", "另一分支", "从首分支起的差距"],
    pair.changes.map(row => [row.item.label, row.from, row.to, deltaText(row.delta)]),
    "逐项目轮候差异");
}

function sequenceTable(current) {
  const rows = current.sequence.map(row => [
    row.index, row.item.label, row.branch.label, row.dwellCount, millis(row.time), millis(row.cumulative),
  ]);
  return tableBox(["序号", "目标", "所在分支", "经过格数", "当前耗时", "累计耗时"], rows,
    "预估到达时间", "这个板面未设置目标序列");
}

export class PlanningView {
  constructor(parent, notify, save) {
    Object.assign(this, {parent, notify, save});
    const find = id => parent.querySelector("#" + id);
    this.header = find("planning-record");
    this.board = find("blueprint");
    this.detail = find("cell-detail");
    this.warningZone = find("warnings");
    this.holdForm = find("hold-form");
    this.weights = find("weights");
    this.summary = find("budget-summary");
    this.rows = find("budget-rows");
    this.scenario = find("scenario");
    this.path = find("target-path");
    this.rehearsal = new RehearsalView(parent, notify);
    this.holdForm.addEventListener("submit", event => this.onHold(event));
    this.weights.addEventListener("submit", event => this.onWeights(event));
    find("estimate").addEventListener("click", () => this.updateWeights(false));
    find("access-export").addEventListener("click", () => this.export());
  }

  load(record, generation) {
    if (!record) {
      this.session = null;
      return;
    }
    if (!this.session || this.session.record !== record) {
      this.session = new PlanningSession(record);
      const {minHold, longHold} = record.profile;
      const hold = this.holdForm.elements.hold;
      hold.min = minHold;
      hold.max = longHold - 1;
      hold.value = this.session.hold;
    }
    this.generation = generation;
    this.header.textContent = record.profile.name;
    this.drawBoard();
    this.renderEstimates();
  }

  drawBoard() {
    const {layout, focus} = this.session;
    this.board.replaceChildren(boardBox(layout.grid, focus, id => this.selectCell(id)));
    const spot = this.session.focusedCell();
    const list = spot.neighbors.map(row => [
      row.direction, row.item.label, row.distance, physicalCaption(row.item),
    ]);
    this.detail.replaceChildren(
      node("h3", spot.item.label),
      properties([
        ["标识", spot.item.id],
        ["实体位置", physicalCaption(spot.item)],
        ["扫描路径", spot.group.label + "，第 " + spot.group.index + " / " + spot.group.total + " 格"],
      ]),
      tableBox(["位置", "相邻项目", "距离", "坐标"], list, "最近相邻项目", "四个方向无同排或同列项目"),
    );
    this.warningZone.replaceChildren(warnings(layout));
  }

  selectCell(id) {
    this.session.setFocus(id);
    this.drawBoard();
    const selected = [...this.board.querySelectorAll("button")].find(button => button.dataset.cell === id);
    selected?.focus();
  }

  renderEstimates() {
    const pair = this.session.results();
    this.rehearsal.connect(this.session);
    const {current} = pair;
    this.summary.replaceChildren(
      summaryCard("根层分支数", current.plan.length),
      summaryCard("当前目标全程", current.sequence.length ? millis(current.total) : "无目标"),
      summaryCard("本板最长轮候", millis(current.worst)),
      summaryCard("加权平均轮候", current.weighted === null ? "未填写频度" : millis(current.weighted)),
    );
    this.rows.replaceChildren(this.weightTable(current));
    this.scenario.replaceChildren(accessSamples(pair), changesTable(pair));
    this.path.replaceChildren(sequenceTable(current));
  }

  weightTable(current) {
    const values = current.access.map(row => {
      const input = node("input");
      input.type = "number";
      input.min = "0";
      input.max = "50";
      input.step = "1";
      input.required = true;
      input.value = row.weight;
      input.dataset.row = row.item.id;
      input.setAttribute("aria-label", row.item.label + " 的预计频度");
      return [
        row.item.label, row.branch.label, millis(row.first), millis(row.average), millis(row.worst), input,
      ];
    });
    return tableBox(["项目", "实际分支", "从首分支开始", "平均轮候", "最长轮候", "计划频度"],
      values, "逐格轮候估算");
  }

  collectWeights() {
    for (const input of this.rows.querySelectorAll("input")) {
      this.session.setWeight(input.dataset.row, input.valueAsNumber);
    }
  }

  onHold(event) {
    event.preventDefault();
    try {
      this.collectWeights();
      this.session.setHold(this.holdForm.elements.hold.valueAsNumber);
      this.renderEstimates();
      this.notify("已按这次所填短按时长刷新估算");
    } catch (error) {
      this.notify(error.message, true);
    }
  }

  onWeights(event) {
    event.preventDefault();
    this.updateWeights(true);
  }

  async updateWeights(persist) {
    try {
      this.collectWeights();
      const hold = this.session.hold;
      if (persist) {
        const key = this.session.record.key;
        const result = await this.save(key, this.generation, this.session.weightRows());
        if (this.session?.record.key !== key) return;
        this.session = new PlanningSession(result.record);
        this.generation = result.generation;
        this.session.setHold(hold);
      }
      this.renderEstimates();
      this.notify(persist ? "已保存板面项目的计划频度" : "已更新估算");
    } catch (error) {
      this.notify(error.message, true);
    }
  }

  export() {
    try {
      this.collectWeights();
      const result = this.session.results();
      const text = accessCSV(this.session.record, result.current);
      download(text, "text/csv;charset=utf-8", this.session.record.key + "-access.csv");
    } catch (error) {
      this.notify(error.message, true);
    }
  }
}

