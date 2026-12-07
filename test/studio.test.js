import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import {coachCSV} from "../studio/handout/export.js";
import {createHandout, numberedSteps} from "../studio/handout/material.js";
import {matchingScenario, modelPlan} from "../studio/plan/budget.js";
import {checkGrid, orientedNeighbors} from "../studio/plan/grid.js";
import {rehearseGoals} from "../studio/plan/rehearsal.js";
import {emptyShelf, LIBRARY_KEY, StaleShelf, storeShelf, takeShelf} from "../studio/shelf/library.js";
import {beginRecord, shapeRecord} from "../studio/shelf/record.js";
import {importTransfer, inspectTransfer, readTransfer, transferFile} from "../studio/shelf/transfer.js";
import {StudioState} from "../studio/workshop/state.js";
import {STORAGE_KEY} from "../src/profile.js";

const demo = JSON.parse(readFileSync(new URL("../samples/desk.json", import.meta.url), "utf8"));
const time = new Date("2025-01-01T00:00:00Z");
const later = new Date("2025-02-13T02:00:00Z");

function fakeStorage() {
  const map = new Map();
  return {
    getItem(key) {return map.get(key) ?? null;},
    setItem(key, data) {map.set(key, data);},
  };
}

test("shelf saves a real native profile and rejects a stale second window", async () => {
  const storage = fakeStorage();
  const state = new StudioState(storage, demo, () => time);
  const other = new StudioState(storage, demo, () => time);
  const record = await state.capture({name: "现场板", useExample: true});
  await assert.rejects(other.capture({name: "另开窗口", useExample: true}), StaleShelf);
  assert.equal(JSON.parse(storage.getItem(LIBRARY_KEY)).profiles.length, 1);
  assert.equal(storage.getItem(STORAGE_KEY), null);
  assert.equal(state.activate().name, "现场板");
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).name, "现场板");
  other.refresh();
  assert.equal(other.requireSelected().key, record.key);
  await other.saveWeights(record.key, 1, [{id: "flag", weight: 2}]);
  assert.deepEqual(takeShelf(storage).profiles[0].weights, [{id: "flag", weight: 2}]);
});

test("bundle import distinguishes exact copies and conflicts without modifying the originals", () => {
  const original = beginRecord("p-original", demo, time);
  const current = {...emptyShelf(), profiles: [original]};
  const edited = shapeRecord(original, {profile: {...demo, name: "另一个板"}}, later);
  const rows = readTransfer(transferFile([edited]));
  assert.equal(inspectTransfer(current, rows)[0].kind, "conflict");
  const kept = importTransfer(current, rows, "new-only", later);
  assert.deepEqual(kept.profiles, [original]);
  const fork = importTransfer(current, rows, "fork", later, () => "p-copy");
  assert.deepEqual(fork.profiles.map(row => row.key), ["p-original", "p-copy"]);
  assert.equal(fork.profiles[1].profile.name, "另一个板");
  assert.equal(inspectTransfer(current, [original])[0].kind, "same");
  assert.throws(() => storeShelf(fakeStorage(), 0, [original, original]), /重复/);
});

test("blueprint leaves holes and labels the closest actual items", () => {
  const visited = checkGrid(demo);
  assert.equal(visited.grid[0][1], null);
  assert.equal(visited.empty, 5);
  const neighbors = orientedNeighbors(visited.grid, 1, 1);
  assert.deepEqual(neighbors.map(row => [row.direction, row.item.id, row.distance]), [
    ["下", "bell", 1], ["右", "strip", 2],
  ]);
  const items = demo.items.map(row => row.id === "bell" ? {...row, label: demo.items[0].label} : row);
  assert.deepEqual(checkGrid({...demo, items}).duplicateLabels[0].map(row => row.id), ["lamp", "bell"]);
});

test("both scan routes follow the native engine through the planned sequence", () => {
  const profile = {...demo, targets: ["strip", "strip", "flag", "lamp", "timer"]};
  const pair = matchingScenario(profile, [{id: "strip", weight: 7}], 200);
  assert.equal(pair.current.sequence[0].time, 1300);
  assert.equal(pair.current.sequence[1].time, 1300);
  assert.equal(pair.current.sequence[1].cumulative, 2600);
  for (const [mode, model] of [[profile.mode, pair.current], [pair.otherMode, pair.alternate]]) {
    const actual = rehearseGoals({...profile, mode}, 200);
    assert.equal(actual.complete, true);
    assert.equal(actual.elapsed, model.total);
    assert.deepEqual(actual.rows.map(row => row.actual), profile.targets);
    assert.equal(actual.trace.summary.phase, "stopped");
  }
  assert.throws(() => modelPlan(profile, [], demo.longHold), /短按范围/);
});

test("handout keeps real item identity, order, and safe CSV cell content", () => {
  const record = beginRecord("p-coach", {...demo, targets: ["strip", "timer", "strip"]}, time);
  const active = shapeRecord(record, {briefing: {
    title: "示范讲义", notes: "", prompts: [
      {id: "strip", text: "=灯带"},
      {id: "timer", text: "看位置"},
    ],
  }}, later);
  const sheet = createHandout(active);
  assert.deepEqual(numberedSteps(sheet, true)[0].targets.map(row => row.number), [1, 3]);
  assert.equal(sheet.targets[1].position, "第 3 行，第 4 列");
  const csv = coachCSV(sheet, {byBranch: true, branch: "第 1 行"});
  assert.match(csv, /'=灯带/);
  assert.doesNotMatch(csv, /看位置/);
  assert.match(csv, /timer/);
});

