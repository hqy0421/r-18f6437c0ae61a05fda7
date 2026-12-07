import {physicalCaption, physicalGrid} from "../plan/grid.js";
import {buildPlan} from "../../src/scan.js";

const keys = new Map([
  ["Space", "空格"], ["Enter", "Enter"], ["KeyJ", "J"], ["KeyK", "K"],
]);

export function describeTiming(profile) {
  const key = keys.get(profile.key) ?? profile.key;
  return [
    ["开关键", key],
    ["每格停留", profile.dwell + " ms"],
    ["短按持续", profile.minHold + " 至小于 " + profile.longHold + " ms"],
    ["长按持续", "从 " + profile.longHold + " ms 起"],
    ["根层轮转上限", profile.rootRounds ? profile.rootRounds + " 轮，到限暂停" : "不限"],
    ["分支轮转上限", profile.branchRounds ? profile.branchRounds + " 轮，到限退回根层入口" : "不限"],
    ["路径", profile.mode === "rows" ? "按行进组" : "按名称分组"],
  ];
}

export function createHandout(record) {
  const {profile, briefing} = record;
  const plan = buildPlan(profile);
  const items = new Map();
  for (const branch of plan) {
    branch.items.forEach((item, index) => {
      items.set(item.id, {
        id: item.id,
        label: item.label,
        branch: branch.label,
        position: physicalCaption(item),
        order: index + 1,
      });
    });
  }
  return {
    title: briefing.title,
    note: briefing.notes,
    sourceName: profile.name,
    modified: record.modified,
    timing: describeTiming(profile),
    grid: physicalGrid(profile.items),
    targets: profile.targets.map((id, i) => ({number: i + 1, ...items.get(id)})),
    callouts: briefing.prompts.map((line, i) => ({
      number: i + 1, text: line.text, ...items.get(line.id),
    })),
  };
}

export function groupReference(profile) {
  const references = new Map();
  for (const {items, label} of buildPlan(profile)) {
    items.forEach((item, index) => {
      references.set(item.id, {
        label,
        index: index + 1,
        total: items.length,
      });
    });
  }
  return references;
}

export function findCalloutCards(handout, branch) {
  return branch ? handout.callouts.filter(card => card.branch === branch) : handout.callouts;
}

export function numberedSteps(handout, byBranch) {
  if (!byBranch) {
    return [{branch: null, targets: handout.targets}];
  }
  const branches = new Map();
  for (const target of handout.targets) {
    if (!branches.has(target.branch)) branches.set(target.branch, []);
    branches.get(target.branch).push(target);
  }
  return [...branches].map(([branch, targets]) => ({branch, targets}));
}

