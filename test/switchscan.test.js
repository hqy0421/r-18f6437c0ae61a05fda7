import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { validateProfile, loadProfile, saveProfile, STORAGE_KEY } from '../src/profile.js';
import { buildPlan, ScanClock } from '../src/scan.js';
import { SwitchInput } from '../src/input.js';
import { Practice } from '../src/practice.js';

const example = JSON.parse(readFileSync(new URL('../samples/desk.json', import.meta.url), 'utf8'));

test('row scans keep holes out and group ordering follows first occupied position', () => {
  const draft = validateProfile({...example, items: [...example.items].reverse()});
  const ids = plan => plan.map(branch => branch.items.map(item => item.id));
  assert.deepEqual(ids(buildPlan(draft)), [['lamp', 'strip'], ['bell', 'flag'], ['fan', 'blind', 'timer']]);
  assert.deepEqual(ids(buildPlan({...draft, mode: 'groups'})),
    [['lamp', 'strip'], ['bell', 'flag', 'timer'], ['fan', 'blind']]);
});

test('an invalid layout or threshold leaves the last saved profile intact', () => {
  const stored = new Map();
  const store = {getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value)};
  const saved = saveProfile(store, {...example, key: 'KeyJ'});
  const items = saved.items.map(item => ({...item}));
  items[1].col = items[0].col;
  assert.throws(() => saveProfile(store, {...saved, items}), /重叠/);
  assert.throws(() => saveProfile(store, {...saved, minHold: 700}), /长按阈值/);
  assert.deepEqual(loadProfile(store, example).profile, saved);
  stored.set(STORAGE_KEY, '{');
  assert.ok(loadProfile(store, example).warning);
});

test('elapsed deadlines advance deterministically and preserve remainder after pause', () => {
  const clock = new ScanClock(buildPlan(example), 900, 0);
  assert.equal(clock.advance(899), null);
  assert.deepEqual(clock.advance(900), {from: 'rows:1', to: 'rows:2', first: 900, steps: 1});
  assert.deepEqual(clock.advance(3800), {from: 'rows:2', to: 'rows:2', first: 1800, steps: 3});
  clock.freeze(4100);
  assert.equal(clock.advance(10000), null);
  assert.equal(clock.cursor(10000).remaining, 400);
  clock.resume(10000);
  assert.equal(clock.advance(10399), null);
  assert.equal(clock.advance(10400).to, 'rows:3');
});

test('switch duration uses inclusive boundaries and rejects repeats and stray releases', () => {
  const input = new SwitchInput(example);
  for (const [duration, kind] of [[74, 'brief'], [75, 'short'], [649, 'short'], [650, 'long']]) {
    assert.equal(input.press('Space', false, 100), true);
    assert.equal(input.press('Space', true, 110), false);
    assert.equal(input.release('Enter', 120), null);
    assert.deepEqual(input.release('Space', 100 + duration), {kind, duration});
    assert.equal(input.release('Space', 2000), null);
  }
});

test('press time locks a leaf even if its dwell ends before release', () => {
  const run = new Practice(example, 0);
  assert.equal(run.keyDown('Space', false, 0), true);
  run.keyUp('Space', 100);
  run.keyDown('Space', false, 1850);
  run.tick(2100);
  assert.equal(run.scan.current().id, 'strip');
  run.keyUp('Space', 2200);
  assert.deepEqual(run.chosen, [{id: 'strip', goal: 'strip', match: true}]);
  assert.equal(run.scan.current().id, 'rows:1');
  assert.equal(run.export().events.find(event => event.kind === 'up' && event.at === 2200).cursor.id, 'strip');
});

test('a brief hold preserves the remaining dwell without advancing or selecting', () => {
  const run = new Practice(example, 0);
  run.keyDown('Space', false, 880);
  run.keyUp('Space', 910);
  run.tick(929);
  assert.equal(run.scan.current().id, 'rows:1');
  run.tick(930);
  assert.equal(run.scan.current().id, 'rows:2');
  assert.equal(run.chosen.length, 0);
});

test('long release backs out of a branch, pauses at root, and resumes its remaining time', () => {
  const run = new Practice(example, 1000);
  run.keyDown('Space', false, 1000);
  run.keyUp('Space', 1100);
  run.keyDown('Space', false, 1200);
  run.keyUp('Space', 1850);
  assert.equal(run.scan.current().id, 'rows:1');
  run.keyDown('Space', false, 1950);
  run.keyUp('Space', 2600);
  assert.equal(run.phase, 'paused');
  assert.equal(run.scan.cursor(3000).remaining, 800);
  run.resume(4000);
  run.tick(4799);
  assert.equal(run.scan.current().id, 'rows:1');
  run.tick(4800);
  assert.equal(run.scan.current().id, 'rows:2');
  assert.deepEqual(run.journal.events.filter(event => ['back', 'pause', 'resume'].includes(event.kind))
    .map(event => event.kind), ['back', 'pause', 'resume']);
});

test('a canceled press never selects after recovery and the report stays tied to the running profile', () => {
  const draft = structuredClone(example);
  const run = new Practice(draft, 10);
  run.keyDown('Space', false, 20);
  run.pause(50, 'blur');
  draft.items[0].label = '修改后的草稿';
  run.resume(1900);
  assert.equal(run.keyUp('Space', 2000), false);
  assert.equal(run.chosen.length, 0);
  run.stop(2100);
  const report = run.export();
  assert.equal(report.profile.items[0].label, '台灯');
  assert.deepEqual(report.events.map(({seq, at, kind}) => [seq, at, kind]),
    [[1, 0, 'start'], [2, 10, 'down'], [3, 40, 'cancel'], [4, 40, 'pause'],
      [5, 1890, 'resume'], [6, 2090, 'stop']]);
  report.events[0].cursor.ids.push('bogus');
  assert.ok(!run.export().events[0].cursor.ids.includes('bogus'));
});
