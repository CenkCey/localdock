const assert = require('assert');
const { createLock, runExclusive } = require('../src/lock');
const { createLockout, hashToken, safeEqual, generatePin } = require('../src/auth');
const { sanitizeName } = require('../src/files');
const { normalize } = require('../src/input');
const { validateLayout, defaultLayout } = require('../src/layout');
const { ACTION_NAMES, isAction, parseParams } = require('../src/actions');
const { windowsCommand } = require('../src/platform/commands');
const { solidPng } = require('../src/platform/png');
const { createStderrLog } = require('../src/platform/stderrlog');
const lcu = require('../src/lcu');
const { createAudioSetter } = require('../src/commands');
const { createApps } = require('../src/apps');
const { createWinList } = require('../src/winlist');
const { createLol, lolKey } = require('../src/lol');
const { createTelegram, TEXTS } = require('../src/telegram');

async function testLock() {
  const lock = createLock();
  const slow = lock.run(() => new Promise((r) => setTimeout(() => r('done'), 50)));
  assert.strictEqual(lock.held, true);
  const second = await lock.run(async () => 'never');
  assert.strictEqual(second.busy, true);
  assert.deepStrictEqual(await runExclusive(lock, async () => ({ ok: true })), { ok: false, error: 'BUSY' });
  assert.deepStrictEqual(await slow, { busy: false, value: 'done' });
  assert.strictEqual(lock.held, false);
  assert.strictEqual((await lock.run(async () => 'again')).value, 'again');
  const failing = await runExclusive(lock, async () => {
    throw new Error('boom');
  });
  assert.deepStrictEqual(failing, { ok: false, error: 'EXEC_FAILED' });
  const coded = await runExclusive(lock, async () => {
    const e = new Error('t');
    e.code = 'TIMEOUT';
    throw e;
  });
  assert.deepStrictEqual(coded, { ok: false, error: 'TIMEOUT' });
  assert.strictEqual(lock.held, false);
}

function testLockout() {
  let t = 1000;
  const lockout = createLockout(() => t);
  for (let i = 0; i < 9; i += 1) assert.strictEqual(lockout.fail('1.1.1.1'), false);
  assert.strictEqual(lockout.blocked('1.1.1.1'), false);
  assert.strictEqual(lockout.fail('1.1.1.1'), true);
  assert.strictEqual(lockout.blocked('1.1.1.1'), true);
  assert.strictEqual(lockout.blocked('2.2.2.2'), false);
  t += 59000;
  assert.strictEqual(lockout.blocked('1.1.1.1'), true);
  t += 2000;
  assert.strictEqual(lockout.blocked('1.1.1.1'), false);
  for (let i = 0; i < 9; i += 1) lockout.fail('3.3.3.3');
  t += 5 * 60 * 1000 + 1;
  assert.strictEqual(lockout.fail('3.3.3.3'), false);
  for (let i = 0; i < 9; i += 1) lockout.fail('4.4.4.4');
  lockout.clear('4.4.4.4');
  assert.strictEqual(lockout.fail('4.4.4.4'), false);
}

function testAuthHelpers() {
  assert.match(generatePin(), /^\d{6}$/);
  assert.strictEqual(hashToken('abc').length, 64);
  assert.strictEqual(safeEqual('abc', 'abc'), true);
  assert.strictEqual(safeEqual('abc', 'abd'), false);
  assert.strictEqual(safeEqual('abc', 'abcd'), false);
}

function testSanitize() {
  assert.strictEqual(sanitizeName('photo.jpg'), 'photo.jpg');
  assert.strictEqual(sanitizeName('../../etc/passwd'), 'passwd');
  assert.strictEqual(sanitizeName('C:\\Windows\\sys.ini'), 'sys.ini');
  assert.strictEqual(sanitizeName('evil<>:"|?*.txt'), 'evil.txt');
  assert.strictEqual(sanitizeName('name...'), 'name');
  assert.strictEqual(sanitizeName('name. . '), 'name');
  assert.strictEqual(sanitizeName('CON'), '_CON');
  assert.strictEqual(sanitizeName('nul.txt'), '_nul.txt');
  assert.strictEqual(sanitizeName('com1.tar.gz'), '_com1.tar.gz');
  assert.strictEqual(sanitizeName('console.txt'), 'console.txt');
  assert.strictEqual(sanitizeName(''), 'upload');
  assert.strictEqual(sanitizeName('...'), 'upload');
  assert.strictEqual(sanitizeName('  '), 'upload');
  assert.strictEqual(sanitizeName('a\u0000b\nc.txt'), 'abc.txt');
  const long = sanitizeName(`${'x'.repeat(400)}.png`);
  assert.ok(long.length <= 150 && long.endsWith('.png'));
}

function testInputNormalize() {
  assert.deepStrictEqual(normalize({ type: 'move', dx: 4.4, dy: -2 }), { type: 'move', dx: 4, dy: -2 });
  assert.deepStrictEqual(normalize({ type: 'move', dx: 999, dy: -999 }), { type: 'move', dx: 200, dy: -200 });
  assert.strictEqual(normalize({ type: 'move', dx: 'a', dy: 1 }), null);
  assert.strictEqual(normalize({ type: 'move', dx: NaN, dy: 1 }), null);
  assert.strictEqual(normalize({ type: 'move', dx: 1 }), null);
  assert.deepStrictEqual(normalize({ type: 'click', button: 'left' }), { type: 'click', button: 'left', count: 1 });
  assert.strictEqual(normalize({ type: 'click', button: 'left', count: 3 }), null);
  assert.strictEqual(normalize({ type: 'click', button: 'x' }), null);
  assert.deepStrictEqual(normalize({ type: 'scroll', dy: -50 }), { type: 'scroll', dx: 0, dy: -20 });
  assert.strictEqual(normalize({ type: 'scroll', dx: 0, dy: 0 }), null);
  assert.strictEqual(normalize({ type: 'key', key: 'f13' }), null);
  assert.deepStrictEqual(normalize({ type: 'key', key: 'pagedown' }), { type: 'key', key: 'pagedown' });
  assert.deepStrictEqual(normalize({ type: 'text', text: 'héllo \u{1F600}' }), { type: 'text', text: 'héllo \u{1F600}' });
  assert.strictEqual(normalize({ type: 'text', text: 'a'.repeat(201) }), null);
  assert.strictEqual(normalize({ type: 'text', text: 'a'.repeat(200) }).text.length, 200);
  assert.strictEqual(normalize({ type: 'text', text: '\n\t' }), null);
  assert.strictEqual(normalize(null), null);
  assert.strictEqual(normalize([]), null);
  assert.strictEqual(normalize({ type: '__proto__' }), null);
}

function testLayout() {
  const def = defaultLayout();
  assert.deepStrictEqual(def.pages.map((p) => p.tiles.length), [8, 4]);
  assert.deepStrictEqual(def.pages.flatMap((p) => p.tiles.map((t) => t.ref)), ACTION_NAMES);
  assert.strictEqual(validateLayout(def, () => false).ok, true);
  const tile = { id: 't1', kind: 'url', ref: 'https://example.com', label: null };
  const wrap = (t) => ({ version: 1, pages: [{ id: 'p1', tiles: t }] });
  assert.strictEqual(validateLayout(wrap([tile]), () => false).ok, true);
  assert.strictEqual(validateLayout(wrap([{ ...tile, ref: 'file:///c:/x' }]), () => false).ok, false);
  assert.strictEqual(validateLayout(wrap([tile, tile]), () => false).ok, false);
  assert.strictEqual(validateLayout(wrap([{ id: 'a', kind: 'app', ref: 'app_123456' }]), () => false).ok, false);
  assert.strictEqual(validateLayout(wrap([{ id: 'a', kind: 'app', ref: 'app_123456' }]), () => true).ok, true);
  assert.strictEqual(validateLayout(wrap([{ id: 'a', kind: 'action', ref: '__proto__' }]), () => true).ok, false);
  assert.strictEqual(validateLayout({ version: 1, pages: [] }, () => true).ok, false);
}

function testActions() {
  assert.strictEqual(isAction('__proto__'), false);
  assert.strictEqual(isAction('OPEN_CMD'), true);
  assert.deepStrictEqual(parseParams('VOLUME_UP', undefined), { ok: true, steps: 5 });
  assert.deepStrictEqual(parseParams('VOLUME_UP', { steps: 25 }), { ok: true, steps: 25 });
  assert.strictEqual(parseParams('VOLUME_UP', { steps: 26 }).ok, false);
  assert.strictEqual(parseParams('VOLUME_UP', { steps: '3' }).ok, false);
  assert.strictEqual(parseParams('OPEN_CMD', null).ok, false);
  assert.strictEqual(parseParams('OPEN_CMD', []).ok, false);
}

function testWindowsCommands() {
  for (const name of ACTION_NAMES) assert.ok(typeof windowsCommand(name, 3) === 'string', name);
  assert.strictEqual(windowsCommand('SLEEP_PC'), 'rundll32.exe powrprof.dll,SetSuspendState 0,1,0');
  assert.ok(windowsCommand('VOLUME_UP', 3).includes('[char]175'));
  assert.strictEqual(windowsCommand('VOLUME_UP', 99), null);
  assert.strictEqual(windowsCommand('__proto__', 1), null);
  assert.strictEqual(windowsCommand('format c:', 1), null);
}

function testPng() {
  const png = solidPng(8, 8, [1, 2, 3]);
  assert.strictEqual(png.subarray(1, 4).toString(), 'PNG');
  assert.strictEqual(png.readUInt32BE(16), 8);
}

function testStderrLog() {
  const out = [];
  const log = createStderrLog('[helper]', 3, (l) => out.push(l));
  log.add('one\r\ntwo\n\nthr');
  log.add('ee\nfour\nfive');
  assert.strictEqual(log.flush(), true);
  assert.deepStrictEqual(out, ['[helper] one', '[helper] two', '[helper] three']);
  log.add('later\n');
  assert.strictEqual(log.flush(), false);
  assert.strictEqual(out.length, 3);
  const quiet = [];
  const other = createStderrLog('[helper]', 20, (l) => quiet.push(l));
  other.add('x\n');
  other.discard();
  assert.strictEqual(other.flush(), false);
  assert.strictEqual(quiet.length, 0);
  const tail = [];
  const last = createStderrLog('[helper]', 20, (l) => tail.push(l));
  last.add('no newline');
  last.flush();
  assert.deepStrictEqual(tail, ['[helper] no newline']);
}

function testLcuParse() {
  const cmd = '"C:/Riot Games/League of Legends/LeagueClientUx.exe" "--riotclient-auth-token=x" "--app-port=54321" "--remoting-auth-token=Ab_c-12" "--install-directory=C:/Riot Games/League of Legends"';
  assert.deepStrictEqual(lcu.parseArgs(cmd), { port: 54321, token: 'Ab_c-12' });
  assert.strictEqual(lcu.parseArgs('--app-port=1'), null);
  assert.strictEqual(lcu.parseArgs(null), null);
  assert.strictEqual(lcu.installDir(cmd), 'C:/Riot Games/League of Legends');
  assert.deepStrictEqual(lcu.parseLockfile('LeagueClient:1234:61000:pw-9:https\n'), { port: 61000, token: 'pw-9' });
  assert.strictEqual(lcu.parseLockfile('garbage'), null);
}

function fakeLcu() {
  const f = { up: true, phase: 'Lobby', timer: 0, response: 'None', posts: [] };
  f.platform = {
    lolFind: async () => (f.up ? { port: 1, token: 't' } : null),
    lcu: async (conn, method, p) => {
      if (!f.up) throw Object.assign(new Error('x'), { code: 'ECONNREFUSED' });
      if (p.endsWith('gameflow-phase')) return { status: 200, body: f.phase };
      if (method === 'POST') {
        f.posts.push(p);
        f.response = p.endsWith('accept') ? 'Accepted' : 'Declined';
        return { status: 204, body: null };
      }
      return f.phase === 'ReadyCheck' ? { status: 200, body: { timer: f.timer, playerResponse: f.response } } : { status: 404 };
    }
  };
  return f;
}

async function testLol() {
  const f = fakeLcu();
  const ticks = [];
  let clock = 1000;
  const lol = createLol({ platform: f.platform, caps: { lol: true }, active: () => true, onTick: (c, changed) => ticks.push(changed), now: () => clock });
  assert.deepStrictEqual(await lol.tick(), { phase: 'Lobby', readyCheck: null });
  f.phase = 'ReadyCheck';
  f.timer = 1;
  const a = await lol.tick();
  assert.deepStrictEqual(a.readyCheck, { id: 'rc_1000', secondsLeft: 11, response: 'None' });
  clock = 2000;
  f.timer = 4;
  ticks.length = 0;
  const b = await lol.tick();
  assert.strictEqual(b.readyCheck.id, 'rc_1000');
  assert.strictEqual(b.readyCheck.secondsLeft, 8);
  assert.deepStrictEqual(ticks, [false]);
  assert.deepStrictEqual(await lol.respond('rc_999', true), { ok: false, error: 'NOT_FOUND' });
  assert.deepStrictEqual(await lol.respond('rc_1000', true), { ok: true });
  assert.strictEqual(lol.get().readyCheck.response, 'Accepted');
  assert.deepStrictEqual(await lol.respond('rc_1000', false), { ok: true });
  assert.strictEqual(f.posts.length, 2);
  f.timer = 0.5;
  f.response = 'None';
  assert.strictEqual((await lol.tick()).readyCheck.id, 'rc_2000');
  f.up = false;
  assert.strictEqual(await lol.tick(), null);
  assert.deepStrictEqual(await lol.respond('rc_2000', true), { ok: false, error: 'NOT_FOUND' });
  assert.strictEqual(lolKey(null), '');
  assert.strictEqual(lolKey({ phase: 'ReadyCheck', readyCheck: { id: 'rc_1', secondsLeft: 3, response: 'None' } }), 'ReadyCheck|rc_1|None');
}

async function testTelegram() {
  const calls = [];
  let file = { token: 'SECRET123:abc', chatId: null };
  const store = { read: () => file, write: (n, d) => (file = d) };
  const pin = '424242';
  const auth = { lockout: createLockout(), checkPin: (p) => p === pin };
  let visible = false;
  const hub = { anyVisible: () => visible };
  const lol = { respond: async (id, accept) => (id === 'rc_5' ? { ok: true } : { ok: false, error: 'NOT_FOUND' }) };
  const call = async (token, method, body) => {
    calls.push({ token, method, body });
    if (method === 'editMessageText') throw Object.assign(new Error(`https://x/bot${token}`), { code: '400' });
    return method === 'sendMessage' ? { message_id: 77 } : true;
  };
  const warns = [];
  const origWarn = console.warn;
  const origLog = console.log;
  console.warn = (m) => warns.push(String(m));
  console.log = () => {};
  try {
    const tg = createTelegram({ store, auth, hub, lol, call });
    assert.strictEqual(tg.paired(), false);
    const msg = (text, id = 9) => ({ message: { text, chat: { id, type: 'private' } } });
    await tg.handleUpdate(msg('/start 000000'));
    assert.strictEqual(calls.pop().body.text, TEXTS.badPin);
    await tg.handleUpdate(msg('hello'));
    assert.strictEqual(calls.length, 0);
    await tg.handleUpdate(msg(`/start ${pin}`));
    assert.strictEqual(calls.pop().body.text, TEXTS.paired);
    assert.strictEqual(file.chatId, 9);
    assert.strictEqual(file.token, 'SECRET123:abc');
    assert.strictEqual(tg.paired(), true);

    const rc = (response, id = 'rc_5') => ({ phase: 'ReadyCheck', readyCheck: { id, secondsLeft: 10, response } });
    visible = true;
    tg.onLol(rc('None'));
    assert.strictEqual(calls.length, 0);
    visible = false;
    tg.onLol(rc('None'));
    tg.onLol(rc('None'));
    const sends = calls.filter((c) => c.method === 'sendMessage');
    assert.strictEqual(sends.length, 1);
    assert.strictEqual(sends[0].body.text, TEXTS.found(10));
    assert.deepStrictEqual(sends[0].body.reply_markup.inline_keyboard[0].map((b) => b.callback_data), ['acc:rc_5', 'dec:rc_5']);
    calls.length = 0;

    const cb = (data, chat = 9) => ({ callback_query: { id: 'q1', data, message: { message_id: 77, chat: { id: chat } } } });
    await tg.handleUpdate(cb('acc:rc_5', 10));
    assert.deepStrictEqual([calls[0].method, calls[0].body.text], ['answerCallbackQuery', TEXTS.stale]);
    calls.length = 0;
    await tg.handleUpdate(cb('acc:rc_5'));
    assert.deepStrictEqual([calls[0].method, calls[0].body.text], ['answerCallbackQuery', TEXTS.sent]);
    calls.length = 0;
    tg.onLol(rc('Accepted'));
    tg.onLol({ phase: 'ChampSelect', readyCheck: null });
    await new Promise((r) => setTimeout(r, 10));
    assert.deepStrictEqual(calls.map((c) => c.body.text), [TEXTS.accepted, TEXTS.champSelect]);
    assert.deepStrictEqual(calls[0].body.reply_markup, { inline_keyboard: [] });
    calls.length = 0;
    await tg.handleUpdate(cb('dec:rc_1'));
    assert.strictEqual(calls[0].body.text, TEXTS.stale);
    tg.onLol(rc('None', 'rc_6'));
    tg.onLol(null);
    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(calls.pop().body.text, TEXTS.expired);
    assert.ok(warns.length > 0);
    assert.ok(warns.every((w) => !w.includes('SECRET123')));
  } finally {
    console.warn = origWarn;
    console.log = origLog;
  }
}

async function testAudioSetter() {
  const applied = [];
  let idle = 0;
  const set = createAudioSetter(async (pid, patch) => {
    await new Promise((r) => setTimeout(r, 20));
    if (pid === 9) throw Object.assign(new Error('x'), { code: 'NOT_FOUND' });
    applied.push({ pid, ...patch });
  }, () => (idle += 1));
  const results = await Promise.all([
    set(1, { volume: 10 }),
    set(1, { volume: 20 }),
    set(1, { muted: true }),
    set(1, { volume: 30 }),
    set(2, { volume: 5 }),
    set(9, { muted: true })
  ]);
  assert.deepStrictEqual(results.slice(0, 5).map((r) => r.ok), [true, true, true, true, true]);
  assert.deepStrictEqual(results[5], { ok: false, error: 'NOT_FOUND' });
  assert.deepStrictEqual(applied, [{ pid: 1, volume: 10 }, { pid: 2, volume: 5 }, { pid: 1, volume: 30, muted: true }]);
  assert.strictEqual(idle, 3);
}

async function testExeIcon() {
  const apps = createApps({ platform: { scanApps: async () => [] }, store: { iconsDir: '/nonexistent' } });
  await apps.ready();
  const id = apps.exeIcon('C:\\Program Files\\App\\app.exe');
  assert.match(id, /^exe_[0-9a-f]{8}$/);
  assert.strictEqual(apps.exeIcon('c:\\program files\\app\\APP.EXE'), id);
  assert.strictEqual(apps.exeIcon(''), null);
  assert.strictEqual(apps.exeIcon(undefined), null);
}

async function testWinList() {
  let calls = 0;
  let rows = [{ hwnd: '5', pid: 50, title: 't', app: 'A', path: '', active: true, minimized: false }];
  const wl = createWinList({ platform: { listWindows: async () => (calls++, rows) }, apps: { exeIcon: () => null } });
  assert.strictEqual(wl.pid('5'), undefined);
  assert.strictEqual(await wl.ensure('5'), 50);
  assert.strictEqual(await wl.ensure('5'), 50);
  assert.strictEqual(calls, 1);
  rows = [];
  assert.strictEqual(await wl.ensure('6'), undefined);
  assert.strictEqual(calls, 2);
  assert.strictEqual(wl.pid('5'), undefined);
}

async function run() {
  await testLock();
  testLockout();
  testAuthHelpers();
  testSanitize();
  testInputNormalize();
  testLayout();
  testActions();
  testWindowsCommands();
  testPng();
  testStderrLog();
  testLcuParse();
  await testLol();
  await testTelegram();
  await testAudioSetter();
  await testExeIcon();
  await testWinList();
  console.log('unit tests passed');
}

module.exports = { run };
