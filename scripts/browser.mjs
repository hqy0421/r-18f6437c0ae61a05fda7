import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';

async function waitFor(action, description, timeout = 6500) {
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) {
    const result = await action();
    if (result) return result;
    await sleep(35);
  }
  throw new Error('Timed out waiting for ' + description);
}

async function optionalText(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

function devTools(socket) {
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const response = JSON.parse(event.data);
    const callback = pending.get(response.id);
    if (!callback) return;
    pending.delete(response.id);
    clearTimeout(callback.timer);
    if (response.error) callback.reject(new Error(response.error.message));
    else callback.resolve(response.result);
  });
  return (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Chromium did not answer ' + method));
    }, 5000);
    pending.set(id, {resolve, reject, timer});
    socket.send(JSON.stringify({id, method, params}));
  });
}

const profileDir = await mkdtemp(join(tmpdir(), 'switchscan-browser-'));
const chromium = process.env.CHROMIUM_BIN ?? 'chromium';
const url = process.env.APP_URL ?? 'http://127.0.0.1:4173/';
const launch = ['--headless=new', '--disable-dev-shm-usage', '--no-first-run',
  '--remote-debugging-port=0', '--user-data-dir=' + profileDir, 'about:blank'];
if (process.env.CHROMIUM_NO_SANDBOX === '1') launch.unshift('--no-sandbox');

const browser = spawn(chromium, launch, {stdio: 'ignore'});
const browserDone = new Promise(resolve => {
  browser.once('error', resolve);
  browser.once('exit', () => resolve(null));
});
let socket;
try {
  const portInfo = await waitFor(async () => {
    const message = await Promise.race([browserDone, sleep(1, 'running')]);
    if (message !== 'running') throw message ?? new Error('Chromium exited during launch');
    return optionalText(join(profileDir, 'DevToolsActivePort'));
  }, 'Chromium debugger');
  const port = Number(portInfo.split('\n')[0]);
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await once(socket, 'open', {signal: AbortSignal.timeout(5000)});
  const command = devTools(socket);
  const evaluate = async expression => {
    const response = await command('Runtime.evaluate', {expression, returnByValue: true});
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.text);
    return response.result.value;
  };
  const click = id => evaluate('document.getElementById(' + JSON.stringify(id) + ').click()');
  const phase = value => evaluate('document.getElementById("phase").textContent === ' + JSON.stringify(value));
  const lit = selector => evaluate('Boolean(document.querySelector(' + JSON.stringify(selector) + '))');
  const key = async (duration) => {
    const params = {code: 'KeyJ', key: 'j', windowsVirtualKeyCode: 74, nativeVirtualKeyCode: 74};
    await command('Input.dispatchKeyEvent', {type: 'keyDown', ...params});
    await sleep(duration);
    await command('Input.dispatchKeyEvent', {type: 'keyUp', ...params});
  };
  await command('Page.navigate', {url});
  await waitFor(() => evaluate('document.querySelector("#start")?.disabled === false'), 'sample editor');
  await evaluate(`(() => {
    const form = document.querySelector('#profile').elements;
    for (const [name, value] of Object.entries({mode: 'groups', key: 'KeyJ', dwell: 2000, minHold: 50, longHold: 350})) {
      form.namedItem(name).value = value;
    }
  })()`);
  await click('save');
  await waitFor(() => evaluate('document.querySelector("#plan").textContent.includes("提示铃 → 标记旗 → 沙漏")'),
    'group order');
  await command('Page.reload');
  await waitFor(() => evaluate('document.querySelector("#start")?.disabled === false && document.querySelector("#profile").elements.namedItem("key").value === "KeyJ"'), 'saved keyboard binding');
  await click('start');
  await waitFor(() => lit('[data-item="lamp"][data-active]'), 'lighting group');
  await key(120);
  await waitFor(async () => await lit('[data-item="lamp"][data-active]') &&
    !await lit('[data-item="strip"][data-active]'), 'first leaf');
  await waitFor(() => lit('[data-item="strip"][data-active]'), 'strip leaf');
  await key(120);
  assert.ok(await evaluate('document.querySelector("#last-choice").textContent.includes("灯带（命中）")'));
  await key(470);
  await waitFor(() => phase('已暂停'), 'root long-press pause');
  await click('resume');
  await waitFor(() => phase('扫描中'), 'resume');
  await key(120);
  await key(470);
  await click('stop');

  await command('Page.setDownloadBehavior', {behavior: 'allow', downloadPath: profileDir});
  await click('download');
  const bytes = await waitFor(() => optionalText(join(profileDir, 'switchscan-trace.json')), 'report download');
  const report = JSON.parse(bytes);
  assert.equal(report.profile.mode, 'groups');
  assert.equal(report.profile.key, 'KeyJ');
  assert.equal(report.summary.phase, 'stopped');
  assert.deepEqual(report.summary.choices, [{id: 'strip', goal: 'strip', match: true}]);
  assert.deepEqual(report.events.filter(event => ['enter', 'select', 'pause', 'resume', 'back', 'stop'].includes(event.kind))
    .map(event => event.kind), ['enter', 'select', 'pause', 'resume', 'enter', 'back', 'stop']);
  assert.ok(report.events.every((event, index, events) => event.seq === index + 1 &&
    (index === 0 || event.at >= events[index - 1].at)));
  console.log(JSON.stringify({profile: report.profile.key, mode: report.profile.mode,
    selection: report.summary.choices[0], eventCount: report.events.length}));
  await command('Page.navigate', {url: new URL('/studio/', url).href});
  await waitFor(() => evaluate('document.querySelector("#capture input[name=name]")?.value.length > 0'), 'studio loaded');
  await evaluate(`(() => {
    const input = document.querySelector("#capture input[name=name]");
    input.value = "计时练习盘";
    document.querySelector("#capture button").click();
  })()`);
  await waitFor(() => evaluate('document.getElementById("record-title").textContent === "计时练习盘"'), 'captured real board');
  await evaluate(`document.querySelector('[data-page="plan"]').click()`);
  await waitFor(() => lit('#blueprint [data-cell="strip"]'), 'board geometry');
  await evaluate(`document.querySelector('#blueprint [data-cell="strip"]').click()`);
  assert.match(await evaluate('document.querySelector("#cell-detail").textContent'), /灯带.*照明/s);
  await click('rehearse');
  assert.match(await evaluate('document.querySelector("#rehearsal-steps").textContent'), /全部到达.*与估算一致/s);
  await click('save-rehearsal');
  await waitFor(() => optionalText(join(profileDir, 'DevToolsActivePort')), 'browser still active');
  await evaluate(`(() => {
    const row = document.querySelector('#weights input[data-row="strip"]');
    row.value = 10;
    document.querySelector('#weights button[type=submit], #weights button.primary').click();
  })()`);
  await waitFor(() => evaluate('document.getElementById("status").textContent.includes("已保存板面项目")'), 'weight stored');
  await evaluate(`document.querySelector('[data-page="handout"]').click()`);
  await click('add-callout');
  await evaluate(`(() => {
    document.querySelector('#briefing-form [name="title"]').value = "灯带走查";
    document.querySelector('#callout-list select').value = "strip";
    document.querySelector('#callout-list input').value = "等待灯带亮起，再按开关。";
    document.querySelector('#briefing-form button.primary').click();
  })()`);
  await waitFor(() => evaluate('document.getElementById("status").textContent.includes("已保存带练讲义")'), 'briefing stored');
  await command('Page.reload');
  await waitFor(() => evaluate('document.getElementById("record-title")?.textContent === "计时练习盘"'), 'saved shelf reloads');
  await evaluate(`document.querySelector('[data-page="handout"]').click()`);
  assert.match(await evaluate('document.getElementById("handout-preview").textContent'), /灯带走查.*等待灯带亮起/s);
  await click('export-coach');
  const saved = await waitFor(async () => {
    const names = await readdir(profileDir);
    const file = names.find(name => name.endsWith('-lesson.csv'));
    return file ? await optionalText(join(profileDir, file)) : null;
  }, 'compiled briefing CSV');
  assert.match(saved, /灯带走查.*strip.*等待灯带亮起/s);
  console.log('SwitchScan studio PASS: native-plan board, trial simulation, saved weights, saved handout, restart, and download.');
} finally {
  socket?.close();
  if (browser.pid && browser.exitCode === null && browser.signalCode === null) browser.kill();
  await browserDone;
  await rm(profileDir, {recursive: true, force: true, maxRetries: 3});
}
