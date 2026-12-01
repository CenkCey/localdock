const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { solidPng, TINY_JPEG } = require('./png');
const { codedError } = require('../lock');
const { PHASE_PATH, RC_PATH } = require('../lol');

const APP_NAMES = [
  'Visual Studio Code', 'Google Chrome', 'Mozilla Firefox', 'Spotify', 'Discord', 'Steam',
  'Notepad++', 'VLC media player', 'Slack', 'OBS Studio', 'Paint', 'Windows Terminal', 'Zoom', 'Blender'
];

const TRACKS = [
  { title: 'Golden Hour Drive', artist: 'The Sample Tapes' },
  { title: 'Night Signal', artist: 'Low Orbit' },
  { title: 'Paper Planes', artist: 'Harbor Lights' }
];

function create(config) {
  const tmp = path.join(config.DATA_DIR, 'tmp');
  const delay = Number(process.env.LOCALDOCK_DEV_DELAY_MS) || 0;
  const noBrightness = process.env.LOCALDOCK_DEV_NO_BRIGHTNESS === '1';
  const noWindowView = process.env.LOCALDOCK_DEV_NO_WINDOWVIEW === '1';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const fake = { volume: 30, muted: false, brightness: 70, track: 0, status: 'playing' };
  const log = { input: [], actions: [], launched: [], pastes: 0, clipboard: null, clipboardImage: null, lol: [] };
  let lol = null;
  const audio = [
    { pid: 4242, name: 'Google Chrome', path: 'C:\\fake\\chrome.exe', volume: 80, muted: false },
    { pid: 5151, name: 'Spotify', path: 'C:\\fake\\Spotify.exe', volume: 60, muted: false }
  ];
  log.audio = [];
  log.windows = [];
  log.frames = 0;
  log.taps = [];
  log.scrolls = [];
  const windows = [
    { hwnd: '1001', title: 'YouTube - Google Chrome', pid: 4242, path: 'C:\\fake\\chrome.exe', app: 'Google Chrome', active: true, minimized: false },
    { hwnd: '1002', title: 'notes.txt - Notepad', pid: 6161, path: 'C:\\fake\\notepad.exe', app: 'Notepad', active: false, minimized: false },
    { hwnd: '1003', title: 'Spotify Premium', pid: 5151, path: 'C:\\fake\\Spotify.exe', app: 'Spotify', active: false, minimized: true }
  ];
  let watcher = null;

  function mediaState() {
    const t = TRACKS[fake.track];
    return { status: fake.status, title: t.title, artist: t.artist, thumb: TINY_JPEG };
  }

  const platform = {
    dirs: {
      pictures: path.join(tmp, 'Pictures'),
      downloads: path.join(tmp, 'Downloads')
    },

    async init() {
      fs.mkdirSync(platform.dirs.pictures, { recursive: true });
      fs.mkdirSync(platform.dirs.downloads, { recursive: true });
      return {
        volume: true,
        brightness: !noBrightness,
        media: true,
        input: true,
        clipboard: true,
        capture: true,
        upload: true,
        apps: true,
        lol: true,
        audioApps: true,
        windows: true,
        windowView: !noWindowView
      };
    },

    close() {},

    async runAction(name, steps) {
      if (delay) await sleep(delay);
      log.actions.push({ name, steps });
      if (name === 'VOLUME_UP') fake.volume = Math.min(100, fake.volume + steps * 2);
      if (name === 'VOLUME_DOWN') fake.volume = Math.max(0, fake.volume - steps * 2);
      if (name === 'VOLUME_MUTE') fake.muted = !fake.muted;
      if (name === 'MEDIA_PLAY_PAUSE') fake.status = fake.status === 'playing' ? 'paused' : 'playing';
      if (name === 'MEDIA_NEXT') fake.track = (fake.track + 1) % TRACKS.length;
      if (name === 'MEDIA_PREV') fake.track = (fake.track + TRACKS.length - 1) % TRACKS.length;
    },

    async getVolume() {
      return { volume: fake.volume, muted: fake.muted };
    },

    async setVolume(value) {
      fake.volume = value;
      if (value > 0) fake.muted = false;
    },

    async getBrightness() {
      return noBrightness ? null : fake.brightness;
    },

    async setBrightness(value) {
      fake.brightness = value;
    },

    async getMedia() {
      return mediaState();
    },

    input(event) {
      log.input.push(event);
    },

    watchClipboard(callback) {
      watcher = callback;
    },

    simulateCopy(text) {
      if (watcher) watcher(text);
    },

    async setClipboardText(text) {
      log.clipboard = text;
      if (watcher) watcher(text);
    },

    async setClipboardImage(file) {
      log.clipboardImage = path.basename(file);
    },

    async paste() {
      log.pastes += 1;
    },

    async screenshot(filePath) {
      await fs.promises.writeFile(filePath, solidPng(64, 36, [40, 90, 160]));
      return TINY_JPEG;
    },

    async scanApps() {
      return APP_NAMES.map((name) => ({
        name,
        path: `C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\${name}.lnk`
      }));
    },

    async extractIcon(appPath, out) {
      const h = crypto.createHash('sha1').update(appPath).digest();
      await fs.promises.writeFile(out, solidPng(64, 64, [h[0], h[1], h[2]]));
    },

    async launchApp(appPath) {
      log.launched.push({ kind: 'app', ref: appPath });
    },

    async openFolder(folder) {
      log.launched.push({ kind: 'folder', ref: folder });
    },

    async openUrl(url) {
      log.launched.push({ kind: 'url', ref: url });
    },

    async lolFind() {
      return lol ? { port: 1, token: 'dev' } : null;
    },

    async lcu(conn, method, p) {
      if (!lol) throw codedError('ECONNREFUSED');
      if (method === 'GET' && p === PHASE_PATH) return { status: 200, body: lol.phase };
      if (lol.phase !== 'ReadyCheck') return { status: 404, body: null };
      if (method === 'GET' && p === RC_PATH) {
        return { status: 200, body: { state: 'InProgress', timer: lol.timer, playerResponse: lol.response } };
      }
      if (method === 'POST' && (p === `${RC_PATH}/accept` || p === `${RC_PATH}/decline`)) {
        lol.response = p.endsWith('accept') ? 'Accepted' : 'Declined';
        log.lol.push(p.endsWith('accept') ? 'accept' : 'decline');
        return { status: 204, body: null };
      }
      return { status: 404, body: null };
    },

    async audioApps() {
      return audio.map((a) => ({ ...a }));
    },

    async listWindows() {
      return windows.map((w) => ({ ...w }));
    },

    async windowAct(hwnd, pid, op) {
      const i = windows.findIndex((w) => w.hwnd === hwnd && w.pid === pid);
      if (i < 0) throw codedError('NOT_FOUND');
      log.windows.push({ hwnd, op });
      const w = windows[i];
      if (op === 'close') windows.splice(i, 1);
      if (op === 'minimize') Object.assign(w, { minimized: true, active: false });
      if (op === 'maximize' || op === 'restore') w.minimized = false;
      if (op === 'focus') {
        windows.forEach((x) => (x.active = false));
        Object.assign(w, { minimized: false, active: true });
        windows.unshift(...windows.splice(i, 1));
      }
    },

    async windowShot(hwnd, pid) {
      if (delay) await sleep(delay);
      const w = windows.find((x) => x.hwnd === hwnd && x.pid === pid);
      if (!w) throw codedError('NOT_FOUND');
      if (w.minimized) throw codedError('MINIMIZED');
      log.frames += 1;
      return Buffer.from(TINY_JPEG.split(',')[1], 'base64');
    },

    async windowTap(hwnd, pid, x, y, button) {
      const w = windows.find((v) => v.hwnd === hwnd && v.pid === pid);
      if (!w) throw codedError('NOT_FOUND');
      log.taps.push({ hwnd, x, y, button });
    },

    async windowScroll(hwnd, pid, x, y, dy) {
      const w = windows.find((v) => v.hwnd === hwnd && v.pid === pid);
      if (!w) throw codedError('NOT_FOUND');
      log.scrolls.push({ hwnd, x, y, dy });
    },

    async setAudioApp(pid, patch) {
      if (delay) await sleep(delay);
      const row = audio.find((a) => a.pid === pid);
      if (!row) throw codedError('NOT_FOUND');
      Object.assign(row, patch);
      log.audio.push({ pid, ...patch });
    },

    setLol(phase, timer) {
      if (phase === 'none') lol = null;
      else if (phase) {
        if (!lol || lol.phase !== phase) lol = { phase, timer: 0, response: 'None' };
      }
      if (lol && timer !== undefined) lol.timer = timer;
    },

    log() {
      return log;
    },

    setFake(values) {
      for (const key of ['volume', 'brightness']) {
        if (Number.isInteger(values[key])) fake[key] = values[key];
      }
    }
  };

  return platform;
}

module.exports = { create };
