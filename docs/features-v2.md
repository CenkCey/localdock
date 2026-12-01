# v2 features

This page describes what v2 adds, how each feature works and where its limits are. Wire details are in [protocol.md](protocol.md), setup is in [setup-windows.md](setup-windows.md).

All screenshots below were taken from the client running against the development fake server (`npm run fake` in `client`), so no real windows, audio sessions or matches appear in them.

## League ready check

<img src="assets/ready-check.png" alt="Ready check card with countdown, Accept and Decline" width="760">

When a League of Legends match is found, the phone shows a full-screen card with a countdown and Accept and Decline buttons.

How it works:

1. The helper (`lol_find`) locates the running `LeagueClientUx.exe` and the server reads the local API port and auth token from its command line. If the process is elevated and the command line is empty, the server falls back to the `lockfile` in the default install folder.
2. The server polls the League client on `127.0.0.1`: every 2 s while a client is found, every 1 s during a ready check, every 5 s while none is running. Polling only runs while at least one phone is in the foreground.
3. A change of gameflow phase or ready-check state is pushed to the phone as `STATE.lol`. Accept and Decline go back as `LOL_READY` and are forwarded to the League client.
4. If no phone is in the foreground, the server sends a Telegram message with Accept and Decline buttons instead. Pressing a button on an old message does nothing.

Foreground detection uses the client's `VISIBILITY` event plus a 5 s socket.io ping. A suspended phone stops counting as foreground within about 10 s.

Limits:

- The ready-check `timer` field is assumed to be elapsed seconds in a 12 s window (`READY_SECONDS` in `server/src/lol.js`). This has not been confirmed against a live match yet.
- Auto-accept is deliberately not offered.

### Telegram setup

1. Create a bot with `@BotFather` and copy the token. Treat it as a secret.
2. Save it as `{ "token": "<token>" }` in `%APPDATA%\LocalDock\telegram.json`.
3. Restart LocalDock. The banner shows `Telegram: on (not paired, send /start <PIN> to the bot)`.
4. Send `/start <PIN>` to the bot, using the PIN from the tray panel. The server stores the chat id next to the token and logs `[telegram] paired`.

Only the paired chat can answer a ready check.

## Per-app volume mixer

<img src="assets/volume-mixer.png" alt="Volume mixer with one slider and mute button per app" width="560">

Quick controls, then **Volume mixer**. Each app that currently holds an audio session gets its own slider and mute button, so you can silence a browser without touching the game.

- The helper enumerates the WASAPI sessions of the default output device and groups them per process. Names and icons come from the executable.
- Changes are applied per process id. A fast slider drag keeps the last value and never answers `BUSY`.
- Available when `caps.audioApps` is true.

Limits: only the default output device is covered, and an app with several processes holding sessions can appear more than once.

## Open windows

<img src="assets/windows-list.png" alt="Open windows list with Minimize, Maximize, View and Close actions" width="560">

Quick controls, then **Windows** lists the windows you would see in Alt+Tab. The **...** button on a row reveals Minimize, Maximize, View and Close.

- Tool windows, the shell window and cloaked windows are excluded. Store apps show their own name and icon.
- Close sends `WM_CLOSE`. An application with unsaved work asks to save, nothing is killed.
- Focusing can fail for elevated windows when the server is not elevated and for some full-screen games. The error is shown, nothing else changes.
- Available when `caps.windows` is true.

## Window view

<img src="assets/window-view.png" alt="Live view of a single window with an fps indicator" width="760">

**View** shows a live image of one window. Tap to left click, hold to right click, drag up or down to scroll (finger down scrolls up, like on a phone). The coloured frame above is the fake server's placeholder image, a real window appears in its place.

- Frames are JPEGs from `GET /window/<hwnd>.jpg` as fast as the previous one finishes, capped at about 16 fps (a capture takes 15 to 55 ms on the test PC). The current rate is shown in the corner.
- Capture and clicks run in a second helper instance that is per-monitor DPI aware. It starts on first use and keeps running, so the view never waits behind media and clipboard polling.
- Scrolling sends `WINDOW_SCROLL` wheel notches at the point where the drag started, one request at a time, so a fast drag never queues up or answers `BUSY`.
- Tap coordinates are normalised to the image and mapped to physical pixels, including on secondary monitors with negative coordinates.
- A minimized window returns `MINIMIZED`, restore it from the windows list first.
- Exclusive full-screen games and DRM video render black. This is a Windows limitation.
- Available when `caps.windowView` is true.

## Capabilities

The server tells the client what the PC supports in the `caps` object. A missing capability hides the matching control, so a PC without a feature never shows a dead button. v2 adds `lol`, `audioApps`, `windows` and `windowView`. See [protocol.md](protocol.md).

## Tested on

The Windows-side code was run on Windows 11 with a live League client: window list, window capture, taps, scrolling, per-app volume, League discovery and the ready-check polling, plus a Telegram round trip. The first-run notes below are what is still open.

- The League ready-check window length is assumed to be 12 s (`timer` itself is confirmed as elapsed seconds). The card's countdown can reach 0 a moment early if the real window is shorter.
- Tap and scroll mapping was checked on a secondary monitor at 100 % scaling. Mixed 125 % / 150 % scaling is untested.
- Per-app volume covers the default output device only.

## Trying it without a PC

```
cd client && npm install
PORT=3100 npm run fake      # fake server, PIN 123456
npm run dev                 # client on http://localhost:5173
curl -X POST "http://localhost:3100/__lol?seconds=40"   # start a fake ready check
```
