import {findCalloutCards, numberedSteps} from "./material.js";

function stringValue(value) {
  if (value === undefined || value === null) {
    return "";
  }
  return String(value);
}

function csvField(value) {
  let text = stringValue(value);
  if (/^[=+@-]|^\s+[=+@-]/.test(text)) {
    text = "'" + text;
  }
  return /[\r\n,"]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function csv(rows) {
  return rows.map(row => row.map(csvField).join(",")).join("\r\n") + "\r\n";
}

export function accessCSV(record, model) {
  const list = [
    ["方案", "路径模式", "项目", "名称", "组内位置", "从首分支开始(ms)", "平均轮候(ms)", "最长轮候(ms)", "计划频度", "假定单次按压(ms)"],
  ];
  for (const cell of model.access) {
    list.push([
      record.profile.name, record.profile.mode, cell.item.id, cell.item.label,
      cell.branch.label + " " + (cell.innerIndex + 1), cell.first,
      cell.average, cell.worst, cell.weight, model.assumedHold,
    ]);
  }
  return csv(list);
}

export function coachCSV(handout, options) {
  const rows = [["练习单", "内容", "顺序", "项目", "名称", "分支", "实体位置", "带练口令"]];
  for (const group of numberedSteps(handout, options.byBranch)) {
    for (const row of group.targets) {
      rows.push([handout.title, "练习目标", row.number, row.id, row.label, row.branch, row.position]);
    }
  }
  for (const row of findCalloutCards(handout, options.branch)) {
    rows.push([handout.title, "现场口令", row.number, row.id, row.label, row.branch, row.position, row.text]);
  }
  return csv(rows);
}

export function handoutText(handout, options) {
  const lines = [handout.title, "板面：" + handout.sourceName, "更新：" + handout.modified];
  lines.push("", ...handout.timing.map(([label, value]) => label + "：" + value));
  if (handout.note) {
    lines.push("", handout.note);
  }
  lines.push("", "练习目标");
  for (const group of numberedSteps(handout, options.byBranch)) {
    if (group.branch) {
      lines.push(group.branch);
    }
    for (const row of group.targets) {
      lines.push(row.number + ". " + row.label + "（" + row.position + "，" + row.branch + "）");
    }
  }
  lines.push("", "现场口令");
  for (const row of findCalloutCards(handout, options.branch)) {
    lines.push(row.number + ". " + row.text + " → " + row.label + "（" + row.position + "）");
  }
  return lines.join("\n") + "\n";
}

