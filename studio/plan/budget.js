import {buildPlan} from "../../src/scan.js";

function rootCost(length, destination, from) {
  return (length + destination - from) % length;
}

function pathRows(plan) {
  return plan.flatMap((branch, i) => branch.items.map((item, j) => ({
    item, branch, branchIndex: i, innerIndex: j,
  })));
}

function accessTime(root, inner, profile, hold) {
  return (root + inner) * profile.dwell + 2 * hold;
}

function comparePath(a, b) {
  return b.worst - a.worst || a.item.id.localeCompare(b.item.id);
}

export function modelPlan(profile, weights, hold) {
  if (!Number.isInteger(hold) || hold < profile.minHold || hold >= profile.longHold) {
    throw new Error("计划按压时长必须满足当前短按范围");
  }
  const plan = buildPlan(profile);
  const list = pathRows(plan);
  const byID = new Map(list.map(row => [row.item.id, row]));
  const weightByID = new Map(weights.map(row => [row.id, row.weight]));
  let weightedSum = 0;
  let count = 0;
  const access = list.map(row => {
    const weight = weightByID.get(row.item.id) ?? 0;
    const first = accessTime(row.branchIndex, row.innerIndex, profile, hold);
    const average = accessTime((plan.length - 1) / 2, row.innerIndex, profile, hold);
    const worst = accessTime(plan.length - 1, row.innerIndex, profile, hold);
    weightedSum += weight * average;
    count += weight;
    return {...row, weight, first, average, worst};
  });
  const sequence = [];
  let previous = 0;
  let cumulative = 0;
  for (const [index, id] of profile.targets.entries()) {
    const row = byID.get(id);
    const dwellCount = rootCost(plan.length, row.branchIndex, previous) + row.innerIndex;
    const time = accessTime(dwellCount, 0, profile, hold);
    cumulative += time;
    sequence.push({...row, index: index + 1, dwellCount, time, cumulative});
    previous = row.branchIndex;
  }
  return {
    plan, access: access.sort(comparePath), sequence, assumedHold: hold,
    weighted: count === 0 ? null : weightedSum / count,
    worst: access[0].worst,
    total: cumulative,
  };
}

export function matchingScenario(profile, weights, hold) {
  const current = modelPlan(profile, weights, hold);
  const otherMode = profile.mode === "rows" ? "groups" : "rows";
  const alternate = modelPlan({...profile, mode: otherMode}, weights, hold);
  const alternateItems = new Map(alternate.access.map(row => [row.item.id, row]));
  const changes = current.access.map(row => {
    const other = alternateItems.get(row.item.id);
    return {
      item: row.item, current: row.first, alternate: other.first,
      delta: other.first - row.first,
      from: row.branch.label, to: other.branch.label,
    };
  });
  changes.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.item.id.localeCompare(b.item.id));
  return {current, alternate, changes, currentMode: profile.mode, otherMode};
}

