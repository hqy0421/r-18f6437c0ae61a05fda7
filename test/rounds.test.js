import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { validateProfile, loadProfile, saveProfile } from '../src/profile.js';
import { buildPlan, ScanClock } from '../src/scan.js';
import { Practice } from '../src/practice.js';
import { EVENT_LABELS } from '../src/trace/journal.js';
import { rehearseGoals } from '../studio/plan/rehearsal.js';

const example = JSON.parse(readFileSync(new URL('../samples/desk.json', import.meta.url), 'utf8'));

function shortPress(run, downAt, upAt) {
  assert.equal(run.keyDown('Space', false, downAt), true);
  assert.equal(run.keyUp('Space', upAt), true);
}

function fakeStorage() {
  const map = new Map();
  return {getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value)};
}

test('round limits default to unlimited, validate ranges, and accept alternative field names', () => {
  const legacy = {...example};
  delete legacy.rootRounds;
  delete legacy.branchRounds;
  const defaults = validateProfile(legacy);
  assert.equal(defaults.rootRounds, 0);
  assert.equal(defaults.branchRounds, 0);

  const explicit = validateProfile({...example, rootRounds: 3, branchRounds: 2});
  assert.equal(explicit.rootRounds, 3);
  assert.equal(explicit.branchRounds, 2);
  assert.doesNotThrow(() => validateProfile({...example, rootRounds: 0, branchRounds: 0}));

  for (const [patch, message] of [
    [{rootRounds: -1}, /根层轮转上限/],
    [{branchRounds: 1.5}, /分支内轮转上限/],
    [{rootRounds: 100}, /根层轮转上限/],
    [{branchRounds: '2'}, /分支内轮转上限/],
    [{rootRounds: NaN}, /根层轮转上限/],
  ]) {
    assert.throws(() => validateProfile({...example, ...patch}), message);
  }

  const aliased = validateProfile({
    ...legacy, rootRoundLimit: 3, branchRoundCap: 2, rootMaxRounds: 9,
  });
  assert.equal(aliased.rootRounds, 3);
  assert.equal(aliased.branchRounds, 2);

  const store = fakeStorage();
  const saved = saveProfile(store, {...example, rootRounds: 4, branchRounds: 5});
  assert.equal(saved.rootRounds, 4);
  assert.equal(saved.branchRounds, 5);
  assert.deepEqual(loadProfile(store, example).profile, saved);
});

test('root cap pauses with an explicit reason after one complete root cycle', () => {
  const run = new Practice({...example, rootRounds: 1}, 0);
  // 根层有 3 个分支、停留 900ms：一次迟到的 tick 跨过 3 个边界，正好一整轮。
  run.tick(2700);
  assert.equal(run.phase, 'paused');
  assert.equal(run.pauseReason, 'root-round-limit');
  assert.deepEqual(run.limitInfo, {layer: 'root', used: 1, cap: 1});
  const pauseEvent = run.journal.events.find(event => event.kind === 'pause');
  assert.equal(pauseEvent.detail.reason, 'root-round-limit');
  assert.equal(pauseEvent.detail.rounds, 1);
  assert.equal(pauseEvent.detail.limit, 1);
  assert.equal(run.scan.rootRounds, 1);
  assert.equal(run.scan.cursor(2700).id, 'rows:1');
  // 到限瞬间冻结的是新一圈首位的完整停留余量。
  assert.equal(run.scan.cursor(2700).remaining, 900);
  assert.equal(EVENT_LABELS['round-limit'], '轮次上限');

  run.resume(2700);
  assert.equal(run.phase, 'running');
  assert.equal(run.scan.cursor(2700).remaining, 900);
});

test('root cap counts wrap-around rounds one by one and trips at the configured value', () => {
  const run = new Practice({...example, rootRounds: 2}, 0);
  for (const time of [900, 1800, 2700]) run.tick(time);
  assert.equal(run.phase, 'running');
  assert.equal(run.scan.rootRounds, 1);
  for (const time of [3600, 4500]) run.tick(time);
  assert.equal(run.phase, 'running');
  assert.equal(run.scan.rootRounds, 1);
  run.tick(5400); // 第二次绕回首位
  assert.equal(run.phase, 'paused');
  assert.equal(run.pauseReason, 'root-round-limit');
  assert.equal(run.scan.rootRounds, 2);
});

test('without round caps the scan loops indefinitely without limit events', () => {
  const run = new Practice(example, 0);
  run.tick(100000);
  assert.equal(run.phase, 'running');
  assert.ok(run.scan.rootRounds > 10);
  assert.equal(run.journal.events.filter(event => event.kind === 'round-limit').length, 0);
  assert.equal(run.journal.events.at(-1).kind, 'advance');
});

test('paused time and held-switch time never consume rounds', () => {
  const paused = new Practice({...example, rootRounds: 1}, 0);
  paused.pause(100, 'blur');
  paused.tick(100000); // 暂停期间跨过远超上限的时间
  assert.equal(paused.phase, 'paused');
  assert.equal(paused.scan.rootRounds, 0);
  paused.resume(100000);
  paused.tick(100800);
  assert.equal(paused.scan.rootRounds, 0);
  assert.equal(paused.scan.current().id, 'rows:2');

  const held = new Practice({...example, branchRounds: 1, longHold: 4000}, 0);
  shortPress(held, 0, 100); // 短按进入第 1 行（台灯 → 灯带）
  assert.equal(held.scan.current().id, 'lamp');
  held.keyDown('Space', false, 950); // 按下时余量只剩 50ms，随后按住
  held.tick(5000); // 按住期间的 tick 不推进游标
  assert.equal(held.scan.branchRounds, 0);
  assert.equal(held.scan.current().id, 'lamp');
  assert.equal(held.phase, 'running');
  held.keyUp('Space', 5050); // 长按释放：正常退层
  assert.equal(held.scan.branch, null);
  assert.equal(held.scan.current().id, 'rows:1');
});

test('a keydown whose own tick reaches the root cap is rejected without a down event', () => {
  const run = new Practice({...example, rootRounds: 1}, 0);
  assert.equal(run.keyDown('Space', false, 2700), false);
  assert.equal(run.phase, 'paused');
  assert.equal(run.input.downAt, null);
  assert.equal(run.journal.events.at(-1).kind, 'pause');
  assert.ok(!run.journal.events.some(event => event.kind === 'down'));
});

test('branch cap returns to the exact root position the branch was entered from', () => {
  const run = new Practice({...example, rootRounds: 0, branchRounds: 1}, 0);
  run.tick(900); // 根层高亮从第 1 行移到第 2 行
  assert.equal(run.scan.current().id, 'rows:2');
  shortPress(run, 900, 1000); // 主动进入第 2 行（提示铃 → 标记旗）
  assert.equal(run.scan.branch, 1);
  assert.equal(run.scan.current().id, 'bell');
  run.tick(1900); // 提示铃 → 标记旗
  assert.equal(run.scan.current().id, 'flag');
  run.tick(2800); // 分支内完整一圈，达到上限
  assert.equal(run.phase, 'running'); // 分支到限不暂停整轮练习
  assert.equal(run.scan.branch, null);
  assert.equal(run.scan.current().id, 'rows:2'); // 回到进入时的根层位置

  const limitEvent = run.journal.events.find(event => event.kind === 'round-limit');
  assert.ok(limitEvent);
  assert.deepEqual(limitEvent.detail, {layer: 'branch', rounds: 1, limit: 1, branch: 'rows:2'});
  assert.equal(limitEvent.cursor.id, 'rows:2');
  assert.match(run.notice, /分支内已转满 1 轮/);
});

test('branch cap allows the configured rounds and resets on every deliberate re-entry', () => {
  const run = new Practice({...example, branchRounds: 2}, 0);
  shortPress(run, 0, 100); // 进入第 1 行
  run.tick(1000); // 台灯 → 灯带
  run.tick(1900); // 第一整轮完成（灯带 → 台灯绕回）
  assert.equal(run.phase, 'running');
  assert.equal(run.scan.branch, 0);
  assert.equal(run.scan.branchRounds, 1);
  assert.equal(run.journal.events.filter(event => event.kind === 'round-limit').length, 0);
  run.tick(2800); // 台灯 → 灯带，第二轮进行中
  assert.equal(run.scan.current().id, 'strip');
  run.tick(3700); // 第二整轮完成 → 到限退回
  assert.equal(run.journal.events.filter(event => event.kind === 'round-limit').length, 1);
  assert.deepEqual(run.journal.events.find(event => event.kind === 'round-limit').detail,
    {layer: 'branch', rounds: 2, limit: 2, branch: 'rows:1'});
  assert.equal(run.scan.current().id, 'rows:1');

  // 再次主动进入：计数按这次进入重新开始，仍能拿满 1 轮预算。
  const onceMore = new Practice({...example, branchRounds: 1}, 0);
  shortPress(onceMore, 0, 100);
  onceMore.tick(1000);
  onceMore.tick(1900); // 第一次进入用完
  assert.equal(onceMore.journal.events.filter(e => e.kind === 'round-limit').length, 1);
  shortPress(onceMore, 2000, 2100); // 主动重新进入
  assert.equal(onceMore.scan.branchRounds, 0);
  assert.equal(onceMore.scan.current().id, 'lamp');
  onceMore.tick(3000);
  onceMore.tick(3900);
  assert.equal(onceMore.journal.events.filter(e => e.kind === 'round-limit').length, 2);
  assert.equal(onceMore.scan.current().id, 'rows:1');

  // 引擎层：进入动作本身会清掉残留计数。
  const clock = new ScanClock(buildPlan(example), 900, 0, {branchRounds: 3});
  clock.activate(100);
  clock.branchRounds = 7;
  clock.activate(200); // 短按选择后退出分支
  clock.activate(300); // 再次进入
  assert.equal(clock.branchRounds, 0);
});

test('manual long-press back also ends the branch counting episode', () => {
  const run = new Practice({...example, branchRounds: 2}, 0);
  shortPress(run, 0, 100);
  run.tick(1900); // 完成 1 轮，尚未到上限
  assert.equal(run.scan.branchRounds, 1);
  run.keyDown('Space', false, 2000);
  run.keyUp('Space', 2700); // 按压 700ms ≥ longHold 650 → 长按退层
  assert.equal(run.scan.branch, null);
  assert.equal(run.scan.current().id, 'rows:1');
  assert.equal(run.journal.events.filter(e => e.kind === 'back').length, 1);
  // 重新进入后从 0 开始，仍需拿满配置的 2 轮预算才到限（上一次进入的 1 轮已随退层作废）。
  shortPress(run, 2800, 2900);
  assert.equal(run.scan.branchRounds, 0);
  for (const time of [3800, 4700, 5600, 6500]) run.tick(time);
  assert.equal(run.journal.events.filter(e => e.kind === 'round-limit').length, 1);
  assert.deepEqual(run.journal.events.find(e => e.kind === 'round-limit').detail,
    {layer: 'branch', rounds: 2, limit: 2, branch: 'rows:1'});
  assert.equal(run.scan.current().id, 'rows:1');
});

test('capped profiles keep the studio native rehearsal on the estimated path', () => {
  const profile = {...example, targets: ['strip', 'strip', 'flag', 'lamp', 'timer'], rootRounds: 3, branchRounds: 2};
  const rows = rehearseGoals({...profile, mode: 'rows'}, 200);
  assert.equal(rows.complete, true, rows.failure);
  assert.equal(rows.elapsed, 11000);
  assert.deepEqual(rows.rows.map(row => row.actual), profile.targets);
  const groups = rehearseGoals({...profile, mode: 'groups'}, 200);
  assert.equal(groups.complete, true, groups.failure);
  assert.equal(groups.elapsed, 10100);
  assert.deepEqual(groups.rows.map(row => row.actual), profile.targets);
});

test('exported trace carries round settings, summary counters, and limit events', () => {
  const run = new Practice({...example, branchRounds: 1}, 0);
  shortPress(run, 0, 100);
  run.tick(1000);
  run.tick(1900);
  run.stop(2000);
  const report = run.export();
  assert.equal(report.format, 'switchscan-trace');
  assert.equal(report.profile.branchRounds, 1);
  assert.equal(report.summary.phase, 'stopped');
  assert.equal(report.summary.rounds.branchLimit, 1);
  assert.ok(report.events.some(event => event.kind === 'round-limit'));
  report.events.push({bogus: true});
  assert.ok(!run.export().events.some(event => event.bogus));
});
