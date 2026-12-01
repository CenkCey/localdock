import assert from 'node:assert';
import { createDockClient } from '../src/dockClient.js';
import { startFakeServer } from './fakeServer.mjs';

const server = await startFakeServer({ port: 0 });
const address = `127.0.0.1:${server.port}`;

function harness() {
  const states = [];
  const waiters = [];
  const client = createDockClient({
    onStatus: (s) => {
      states.push(s);
      waiters.splice(0).forEach((w) => w());
    }
  });
  function until(predicate, ms = 3000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout; saw ${states.map((s) => s.status + ':' + (s.error || '')).join(',')}`)), ms);
      const check = () => {
        const hit = states.find(predicate);
        if (hit) {
          clearTimeout(timer);
          resolve(hit);
        } else waiters.push(check);
      };
      check();
    });
  }
  return { client, states, until };
}

const a = harness();
a.client.connect(address, null);
const pin = await a.until((s) => s.status === 'pin');
assert.strictEqual(pin.pinLength, 6);
assert.strictEqual(a.client.submitPin('1234'), false);
assert.strictEqual(a.client.submitPin('123456'), true);
const ready = await a.until((s) => s.status === 'ready');
assert.ok(ready.token && ready.token.length === 64);
assert.ok(ready.httpKey);
assert.strictEqual(ready.caps.volume, true);
assert.ok(ready.actions.includes('SLEEP_PC'));
assert.strictEqual(a.client.httpBase(), `http://${address}`);

const state = await new Promise((resolve) => {
  const got = a.client.last('STATE');
  if (got) resolve(got);
  else a.client.on('STATE', resolve);
});
assert.strictEqual(state.volume, 40);
assert.strictEqual(state.media.title, 'Golden Hour Drive');

const layoutPromise = new Promise((resolve) => a.client.on('LAYOUT', resolve));
const got = await a.client.request('LAYOUT_GET');
assert.strictEqual(got.ok, true);
const pushed = await layoutPromise;
assert.strictEqual(pushed.layout.pages.length, 2);

const bad = await a.client.exec('NOT_A_THING');
assert.strictEqual(bad.ok, false);
assert.strictEqual(bad.error, 'UNKNOWN_ACTION');
const failing = await a.client.exec('OPEN_TASKMGR');
assert.strictEqual(failing.error, 'EXEC_FAILED');
const shot = await a.client.request('CAPTURE_SCREENSHOT', {});
assert.ok(shot.ok && shot.file && shot.thumb.startsWith('data:image'));
const [r1, r2] = await Promise.all([a.client.exec('OPEN_CALC'), a.client.exec('SHOW_DESKTOP')]);
assert.ok(r1.ok && r2.ok && r1.id !== r2.id);

const volumeState = new Promise((resolve) => a.client.on('STATE', (s) => s.volume === 55 && resolve(s)));
await a.client.request('SET_VOLUME', { value: 55 });
assert.strictEqual((await volumeState).volume, 55);

assert.strictEqual(a.client.sendInput({ type: 'move', dx: 1, dy: 1 }), true);
const icon = await fetch(`http://${address}/icons/${server.getLayout().pages[0].tiles[1].ref}.png?k=${a.client.httpKey()}`);
assert.strictEqual(icon.status, 200);
assert.strictEqual((await fetch(`http://${address}/icons/x.png?k=wrong`)).status, 401);
const visLog = async () =>
  (await (await fetch(`http://${address}/__log`)).json()).events.filter((e) => e.event === 'VISIBILITY').map((e) => e.payload.visible);
assert.strictEqual(ready.caps.lol, true);
assert.deepStrictEqual(await visLog(), [true]);
a.client.setVisible(false);
a.client.setVisible(true);
await a.client.request('STATE_GET');
assert.deepStrictEqual(await visLog(), [true, false, true]);

const nothing = await a.client.request('LOL_READY', { checkId: 'rc_0', accept: true });
assert.strictEqual(nothing.error, 'NOT_FOUND');
const found = new Promise((resolve) => a.client.on('STATE', (s) => s.lol && s.lol.readyCheck && resolve(s.lol)));
const started = await (await fetch(`http://${address}/__lol?seconds=5`, { method: 'POST' })).json();
const lol = await found;
assert.strictEqual(lol.phase, 'ReadyCheck');
assert.strictEqual(lol.readyCheck.id, started.id);
assert.strictEqual(lol.readyCheck.response, 'None');
assert.ok(lol.readyCheck.secondsLeft > 0 && lol.readyCheck.secondsLeft <= 5);
assert.strictEqual((await a.client.request('LOL_READY', { checkId: 'rc_stale', accept: true })).error, 'NOT_FOUND');
const acceptedState = new Promise((resolve) => a.client.on('STATE', (s) => s.lol && s.lol.readyCheck && s.lol.readyCheck.response === 'Accepted' && resolve(s)));
assert.strictEqual((await a.client.request('LOL_READY', { checkId: started.id, accept: true })).ok, true);
await acceptedState;
const champ = new Promise((resolve) => a.client.on('STATE', (s) => s.lol && s.lol.phase === 'ChampSelect' && resolve(s)));
await champ;

assert.strictEqual(ready.caps.audioApps, true);
const audioPush = new Promise((resolve) => a.client.on('AUDIO_APPS', resolve));
assert.strictEqual((await a.client.request('AUDIO_APPS_GET')).ok, true);
const audio = (await audioPush).apps;
assert.ok(audio.length > 0 && audio.some((x) => x.icon === null));
const chrome = audio.find((x) => x.name === 'Google Chrome');
assert.strictEqual((await fetch(`http://${address}/icons/${chrome.icon}.png?k=${a.client.httpKey()}`)).status, 200);
const mutedPush = new Promise((resolve) => a.client.on('AUDIO_APPS', (p) => p.apps.some((x) => x.pid === chrome.pid && x.muted) && resolve(p)));
assert.strictEqual((await a.client.request('AUDIO_APP_SET', { pid: chrome.pid, muted: true })).ok, true);
await mutedPush;
assert.strictEqual((await a.client.request('AUDIO_APP_SET', { pid: chrome.pid, volume: 30 })).ok, true);
assert.strictEqual(a.client.last('AUDIO_APPS').apps.find((x) => x.pid === chrome.pid).volume, 30);
assert.strictEqual((await a.client.request('AUDIO_APP_SET', { pid: 1, volume: 30 })).error, 'NOT_FOUND');
assert.strictEqual((await a.client.request('AUDIO_APP_SET', { pid: chrome.pid, volume: 101 })).error, 'BAD_PARAMS');

assert.strictEqual(ready.caps.windows, true);
const getWindows = async () => {
  const push = new Promise((resolve) => {
    const off = a.client.on('WINDOWS', (p) => {
      off();
      resolve(p.items);
    });
  });
  assert.strictEqual((await a.client.request('WINDOWS_GET')).ok, true);
  return push;
};
const wins = await getWindows();
assert.ok(wins.length > 2 && wins[0].active && typeof wins[0].hwnd === 'string');
const notepad = wins.find((w) => w.minimized);
assert.strictEqual((await a.client.request('WINDOW_ACT', { hwnd: notepad.hwnd, op: 'focus' })).ok, true);
const afterFocus = await getWindows();
assert.deepStrictEqual([afterFocus[0].hwnd, afterFocus[0].active, afterFocus[0].minimized], [notepad.hwnd, true, false]);
assert.strictEqual(afterFocus.filter((w) => w.active).length, 1);
assert.strictEqual((await a.client.request('WINDOW_ACT', { hwnd: notepad.hwnd, op: 'close' })).ok, true);
assert.ok(!(await getWindows()).some((w) => w.hwnd === notepad.hwnd));
assert.strictEqual((await a.client.request('WINDOW_ACT', { hwnd: notepad.hwnd, op: 'focus' })).error, 'NOT_FOUND');
assert.strictEqual((await a.client.request('WINDOW_ACT', { hwnd: afterFocus[1].hwnd, op: 'kill' })).error, 'BAD_PARAMS');

assert.strictEqual(ready.caps.windowView, true);
const shotUrl = (hwnd, k = a.client.httpKey()) => `http://${address}/window/${hwnd}.jpg?k=${k}&w=320&t=1`;
const live = afterFocus.find((w) => w.hwnd !== notepad.hwnd && !w.minimized);
const frame = await fetch(shotUrl(live.hwnd));
assert.strictEqual(frame.status, 200);
assert.ok((await frame.arrayBuffer()).byteLength > 0);
assert.strictEqual((await fetch(shotUrl(live.hwnd, 'wrong'))).status, 401);
assert.strictEqual((await fetch(shotUrl('999'))).status, 404);
assert.strictEqual((await a.client.request('WINDOW_ACT', { hwnd: live.hwnd, op: 'minimize' })).ok, true);
assert.strictEqual((await fetch(shotUrl(live.hwnd))).status, 409);
assert.strictEqual((await a.client.request('WINDOW_ACT', { hwnd: live.hwnd, op: 'restore' })).ok, true);
assert.strictEqual((await a.client.request('WINDOW_TAP', { hwnd: live.hwnd, x: 0.5, y: 0.25, button: 'left' })).ok, true);
assert.strictEqual((await a.client.request('WINDOW_TAP', { hwnd: live.hwnd, x: 1.5, y: 0.25, button: 'left' })).error, 'BAD_PARAMS');
assert.strictEqual((await a.client.request('WINDOW_TAP', { hwnd: '999', x: 0.5, y: 0.5, button: 'right' })).error, 'NOT_FOUND');
assert.ok(server.log.events.some((e) => e.event === 'WINDOW_TAP' && e.payload.x === 0.5));
assert.strictEqual((await a.client.request('WINDOW_SCROLL', { hwnd: live.hwnd, x: 0.5, y: 0.5, dy: -3 })).ok, true);
assert.strictEqual((await a.client.request('WINDOW_SCROLL', { hwnd: live.hwnd, x: 0.5, y: 0.5, dy: 0 })).error, 'BAD_PARAMS');
assert.strictEqual((await a.client.request('WINDOW_SCROLL', { hwnd: '999', x: 0.5, y: 0.5, dy: 1 })).error, 'NOT_FOUND');

const key = a.client.httpKey();
a.client.disconnect();

const b = harness();
b.client.connect(address, ready.token);
const viaToken = await b.until((s) => s.status === 'ready');
assert.ok(!b.states.some((s) => s.status === 'pin'));
assert.strictEqual(viaToken.token, null);
assert.notStrictEqual(viaToken.httpKey, key);
await b.client.request('STATE_GET');
assert.deepStrictEqual(await visLog(), [true, false, true, true]);
assert.strictEqual((await fetch(`http://${address}/icons/x.png?k=${key}`)).status, 401);
b.client.disconnect();

const c = harness();
c.client.connect(address, 'deadbeef');
const fallback = await c.until((s) => s.status === 'pin');
assert.strictEqual(fallback.badToken, true);
assert.ok(c.states.some((s) => s.badToken));
c.client.submitPin('123456');
await c.until((s) => s.status === 'ready');
c.client.disconnect();

const d = harness();
d.client.connect(address, null);
await d.until((s) => s.status === 'pin');
const early = await d.client.request('LAYOUT_GET');
assert.deepStrictEqual([early.ok, early.error], [false, 'NOT_CONNECTED']);
assert.strictEqual(d.client.sendInput({ type: 'move', dx: 1, dy: 1 }), false);
d.client.disconnect();

const e = harness();
e.client.connect(address, ready.token);
await e.until((s) => s.status === 'ready');
const timed = await e.client.request('NO_SUCH_EVENT', {}, 150);
assert.deepStrictEqual([timed.ok, timed.error], [false, 'TIMEOUT']);
const inflight = e.client.request('NO_SUCH_EVENT', {}, 5000);
e.client.disconnect();
assert.strictEqual((await inflight).error, 'DISCONNECTED');

const f = harness();
f.client.connect('127.0.0.1:1', null);
assert.strictEqual((await f.until((s) => s.status === 'error')).error, 'UNREACHABLE');
f.client.connect('not valid', null);
assert.strictEqual((await f.until((s) => s.error === 'INVALID_ADDRESS')).status, 'error');

await server.close();
console.log('client tests passed');
