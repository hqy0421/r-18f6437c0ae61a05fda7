import {Practice} from "../../src/practice.js";
import {modelPlan} from "./budget.js";

export function rehearsalStatus(trial, expected) {
  const summary = trial.summary();
  const accepted = summary.choices.at(-1);
  return {
    match: accepted?.match === true && accepted.id === expected.item.id,
    actual: accepted?.id ?? null,
    completed: summary.targetIndex,
  };
}

function shortPress(trial, start, hold) {
  const key = trial.profile.key;
  if (!trial.keyDown(key, false, start)) {
    throw new Error("试按在 " + start + " ms 没有进入练习器");
  }
  const finish = start + hold;
  if (!trial.keyUp(key, finish)) {
    throw new Error("试按在 " + finish + " ms 没有结束");
  }
  return finish;
}

function assertCursor(trial, time, kind, id, stage) {
  const cursor = trial.scan.cursor(time);
  if (cursor.kind !== kind || cursor.id !== id) {
    const error = new Error("第 " + stage + " 步轮候到 " + cursor.id + "，预期为 " + id);
    error.current = cursor.id;
    throw error;
  }
  return cursor;
}

function initialWait(plan, cursor, wanted) {
  const index = plan.findIndex(branch => branch.id === cursor);
  if (index < 0) {
    throw new Error("试按开始时根层位置异常");
  }
  return (plan.length + wanted - index) % plan.length;
}

function sampleRow(engine, expected, hold, preparedAt) {
  const focus = engine.scan.cursor(preparedAt);
  const waits = initialWait(engine.plan, focus.id, expected.branchIndex);
  const enter = preparedAt + waits * engine.profile.dwell;
  engine.tick(enter);
  assertCursor(engine, enter, "branch", expected.branch.id, expected.index);
  const inside = shortPress(engine, enter, hold);
  const hit = inside + expected.innerIndex * engine.profile.dwell;
  engine.tick(hit);
  assertCursor(engine, hit, "item", expected.item.id, expected.index);
  const finish = shortPress(engine, hit, hold);
  const actual = rehearsalStatus(engine, expected);
  return {
    number: expected.index,
    goal: expected.item.id,
    label: expected.item.label,
    branch: expected.branch.label,
    enter,
    inside,
    hit,
    finish,
    expected: expected.cumulative,
    result: actual.match && finish === expected.cumulative ? "agree" : "different",
    ...actual,
  };
}

export function rehearseGoals(profile, hold) {
  const estimate = modelPlan(profile, [], hold);
  const trial = new Practice(profile, 0);
  const rows = [];
  let elapsed = 0;
  let failure = "";
  for (const row of estimate.sequence) {
    try {
      const result = sampleRow(trial, row, hold, elapsed);
      rows.push(result);
      elapsed = result.finish;
      if (result.result !== "agree") {
        failure = "第 " + row.index + " 步原生练习器与预计用时有分歧";
        break;
      }
    } catch (error) {
      failure = error.message;
      break;
    }
  }
  trial.stop(Math.max(elapsed, trial.now));
  return {
    rows,
    complete: rows.length === estimate.sequence.length && !failure,
    targetCount: estimate.sequence.length,
    elapsed: trial.now,
    failure,
    trace: trial.export(),
  };
}

