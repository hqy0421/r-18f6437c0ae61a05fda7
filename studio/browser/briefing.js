import {coachCSV, handoutText} from "../handout/export.js";
import {createHandout, findCalloutCards, numberedSteps} from "../handout/material.js";
import {buildPlan} from "../../src/scan.js";
import {MAX_PROMPTS, readBriefing} from "../shelf/record.js";
import {boardBox, control, download, makeOptionList, node, properties, textField} from "./dom.js";

function numbered(rows, content) {
  const list = node("ol");
  for (const row of rows) {
    const item = node("li");
    item.value = row.number;
    item.append(content(row));
    list.append(item);
  }
  return list;
}

function targetsContent(handout, options) {
  const nodes = [node("h3", "练习目标")];
  const groups = numberedSteps(handout, options.byBranch);
  if (!handout.targets.length) {
    return [...nodes, node("p", "板面还没有练习目标。", "empty")];
  }
  for (const group of groups) {
    if (group.branch) nodes.push(node("p", group.branch));
    nodes.push(numbered(group.targets, row => document.createTextNode(row.label + " · " + row.position)));
  }
  return nodes;
}

function promptContent(handout, options) {
  const nodes = [node("h3", "现场口令")];
  const cards = findCalloutCards(handout, options.branch);
  if (!cards.length) {
    return [...nodes, node("p", "这个范围未写带练口令。", "empty")];
  }
  nodes.push(numbered(cards, row => {
    const section = node("div");
    section.append(node("strong", row.label + " · " + row.position), node("p", row.text, "callout-text"));
    return section;
  }));
  return nodes;
}

function showHandout(handout, options) {
  const elements = [
    node("h2", handout.title), node("p", "板面 · " + handout.sourceName), properties(handout.timing),
  ];
  if (handout.note) elements.push(node("p", handout.note));
  elements.push(
    boardBox(handout.grid),
    ...targetsContent(handout, options),
    ...promptContent(handout, options),
  );
  return elements;
}

export class BriefingView {
  constructor(parent, notify, commit) {
    Object.assign(this, {parent, notify, commit});
    const find = id => parent.querySelector("#" + id);
    this.form = find("briefing-form");
    this.optionsForm = find("handout-options");
    this.callouts = find("callout-list");
    this.output = find("handout-preview");
    this.addButton = find("add-callout");
    this.addButton.addEventListener("click", () => this.appendCallout());
    this.form.addEventListener("input", () => this.preview());
    this.form.addEventListener("submit", event => this.save(event));
    this.optionsForm.addEventListener("input", () => this.preview());
    this.optionsForm.addEventListener("submit", event => event.preventDefault());
    find("export-coach").addEventListener("click", () => this.export(coachCSV, "csv", "text/csv"));
    find("export-text").addEventListener("click", () => this.export(handoutText, "txt", "text/plain"));
    find("print").addEventListener("click", () => this.print());
  }

  load(record, generation) {
    if (!record) {
      this.record = null;
      return;
    }
    if (record === this.record) {
      this.generation = generation;
      return;
    }
    this.record = record;
    this.generation = generation;
    this.parent.querySelector("#briefing-profile").textContent = record.profile.name;
    this.form.elements.title.value = record.briefing.title;
    this.form.elements.notes.value = record.briefing.notes;
    this.callouts.replaceChildren();
    record.briefing.prompts.forEach(item => this.appendCallout(item));
    const branches = buildPlan(record.profile).map(branch => [branch.label, branch.label]);
    const options = this.optionsForm.elements;
    makeOptionList(options.branch, [["", "全部"], ...branches], options.branch.value);
    this.setAppendState();
    this.preview();
  }

  setAppendState() {
    this.addButton.disabled = this.callouts.children.length >= MAX_PROMPTS;
  }

  appendCallout(existing = {}) {
    const row = node("div", undefined, "callout");
    const label = node("select");
    label.dataset.role = "item";
    const choices = this.record.profile.items.map(item => [item.id, item.label + " · " + item.id]);
    makeOptionList(label, choices, existing.id);
    const text = node("input");
    text.type = "text";
    text.dataset.role = "text";
    text.maxLength = 96;
    text.value = existing.text ?? "";
    text.required = true;
    const actions = node("div", undefined, "buttons");
    actions.append(
      control("上移", () => this.move(row, -1)),
      control("下移", () => this.move(row, 1)),
      control("移除口令", () => {
        row.remove();
        this.setAppendState();
        this.preview();
      }),
    );
    row.append(textField("对应板面项目", label), textField("带练口令", text), actions);
    this.callouts.append(row);
    this.setAppendState();
    if (!existing.id) text.focus();
  }

  move(row, direction) {
    const list = this.callouts;
    if (direction < 0 && row.previousElementSibling) {
      list.insertBefore(row, row.previousElementSibling);
    } else if (direction > 0 && row.nextElementSibling) {
      list.insertBefore(row.nextElementSibling, row);
    }
    this.preview();
  }

  read() {
    const fields = this.form.elements;
    return readBriefing(this.record.profile, {
      title: fields.title.value,
      notes: fields.notes.value,
      prompts: Array.from(this.callouts.children, row => ({
        id: row.querySelector('[data-role="item"]').value,
        text: row.querySelector('[data-role="text"]').value,
      })),
    });
  }

  options() {
    const fields = this.optionsForm.elements;
    return {byBranch: fields.byBranch.checked, branch: fields.branch.value};
  }

  preview() {
    if (!this.record) return;
    try {
      const handout = createHandout({...this.record, briefing: this.read()});
      this.output.replaceChildren(...showHandout(handout, this.options()));
    } catch (error) {
      this.output.replaceChildren(node("p", error.message, "empty"));
    }
  }

  async save(event) {
    event.preventDefault();
    event.submitter.disabled = true;
    try {
      const key = this.record.key;
      const result = await this.commit(key, this.generation, this.read());
      if (this.record?.key !== key) return;
      this.record = result.record;
      this.generation = result.generation;
      this.preview();
      this.notify("已保存带练讲义");
    } catch (error) {
      this.notify(error.message, true);
    } finally {
      event.submitter.disabled = false;
    }
  }

  print() {
    try {
      this.read();
      this.preview();
      window.print();
    } catch (error) {
      this.notify(error.message, true);
    }
  }

  export(format, ext, mime) {
    try {
      const handout = createHandout({...this.record, briefing: this.read()});
      download(format(handout, this.options()), mime + ";charset=utf-8", this.record.key + "-lesson." + ext);
    } catch (error) {
      this.notify(error.message, true);
    }
  }
}

