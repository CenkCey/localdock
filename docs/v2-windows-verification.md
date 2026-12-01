# v2 Windows verification checklist

The v2 branch was developed and tested on macOS (unit, integration, e2e, client tests and a successful `dotnet build` of the helper with `EnableWindowsTargeting`). **None of the Windows-specific code has run on Windows yet.** This file is the work list for the first Windows session. If you are an AI coding agent started on the Windows PC: read this file first, do the steps in order, fix what breaks, and tick the boxes.

## 0. Get the branch and build

- [x] `git fetch && git checkout v2`
- [x] `server\build-helper.bat` builds `LocalDock.Helper.exe` (must finish with 0 errors; fix compile errors in `server/helper/*.cs` first, new code is in `LolOps.cs`, `ProcessInfo.cs`, `WindowOps.cs`, `Audio.cs`, `Native.cs`).
- [x] `cd server && npm ci && npm test`
- [x] `server\start-server.bat` (or the tray app in `desktop/`). The terminal prints the address, the PIN and a `Telegram:` line.

## 1. Telegram bot (one time)

Follow the "Telegram (League ready check)" section in `docs/setup-windows.md`:

- [x] Create a bot with `@BotFather`, copy the token. The token is a secret: never commit it, never paste it into logs or issues.
- [x] Write `%APPDATA%\LocalDock\telegram.json` as `{ "token": "<token>" }`.
- [x] Restart the server: the banner must say `Telegram: on (not paired ...)`.
- [x] Send `/start <PIN>` to the bot. The banner/log must now say paired.

## 2. League ready check

- [x] With the League client open, the server finds it (phase appears in `STATE.lol`). Check that `Win32_Process.CommandLine` yields `--app-port` and `--remoting-auth-token`; if League runs as admin the server falls back to the lockfile in the default install folder.
- [x] Phone app open: queue shows "In queue" in the Island; a found match opens the full-screen card; Accept and Decline work.
- [x] Phone app in the background or locked: a Telegram message with Accept/Decline arrives and the buttons work. Pressing a button on an old message does nothing.
- [ ] Confirm the real ready-check `timer` meaning. Confirmed: `timer` counts elapsed whole seconds (0 to 10 on a live check, ChampSelect followed at 10). Still open: whether the window is 10 s or 12 s, so `READY_SECONDS` stays 12.
- [ ] Foreground detection: backgrounding the app sends `VISIBILITY false`; with a suspended app the server stops counting it as foreground within about 10 s (ping 5 s / 5 s).

## 3. Per-app audio mixer

- [x] `caps.audioApps` is true after startup (false means the COM interfaces in `Audio.cs` failed).
- [ ] Chrome (YouTube) and Spotify appear; per-app volume and mute work; names and icons look right.
- [ ] Known limits to confirm: only the default output device; a browser can appear twice when two of its processes hold audio sessions.
- [ ] Dragging a slider quickly keeps the last value and never answers `BUSY`.

## 4. Open windows list

- [ ] The list matches Alt+Tab: nothing missing, nothing extra (Progman, tool windows, cloaked windows excluded).
- [ ] Store apps (Settings, Calculator) show their own name and icon, not "Application Frame Host".
- [ ] Focus, minimize, maximize, restore work. Close only sends `WM_CLOSE` (an app with unsaved work asks to save; nothing is killed).
- [ ] Elevated windows (Task Manager) fail with a clear error when the server is not elevated. A full-screen game may refuse focus.
- [ ] The Alt-key focus fallback does not leave visible side effects in common apps.

## 5. Window view and tap

- [ ] Chrome, Electron (Discord), a Store app and a classic Win32 app render. Black frames for exclusive full-screen games or DRM video are expected.
- [ ] Taps land where the image shows, on a second monitor and at 125 % / 150 % scaling (per-monitor DPI v2 in the `--per-monitor` helper instance). Offset clicks mean the DPI call failed: check `Native.SetPerMonitorDpiAware`.
- [ ] Tap = left click, hold = right click. A minimized window can be restored from the view.
- [ ] CPU use at up to 16 fps is acceptable; the second helper instance starts on first use and stays running.

## 6. iPhone-only checks

- [ ] Typing in the Touchpad keyboard still works after the keyboard hook was moved to `client/src/hooks.js` (text, backspace, enter, accented characters).
- [ ] The new screens look right in landscape: ready-check card, Volume mixer, Windows, window view.

## 7. Wrap up

- [ ] Fix every failure on the `v2` branch with small commits and keep `docs/protocol.md` in sync with any protocol change.
- [ ] Run `cd server && npm test`, `node test/e2e.mjs` and `cd client && npm test`.
- [ ] When everything above is ticked: open a pull request from `v2` to `main`, rename the "Unreleased" entry in `CHANGELOG.md` to the release version, and delete this file.
