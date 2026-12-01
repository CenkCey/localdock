# Changelog

## Unreleased

- League of Legends ready check: card in the app while it is in the foreground, Telegram message with Accept and Decline buttons otherwise (`telegram.json`, pairing with `/start <PIN>`)
- Per-app volume mixer: volume and mute per process, with app icons
- Open windows list with focus, minimize, maximize, restore and close
- Window view: live JPEG of one window (up to about 16 fps), tap to click, hold to right click and drag to scroll, in a separate helper instance that never blocks other commands
- New protocol pieces: `VISIBILITY`, `LOL_READY`, `AUDIO_APPS_GET`/`AUDIO_APP_SET`, `WINDOWS_GET`/`WINDOW_ACT`, `WINDOW_TAP`, `WINDOW_SCROLL`, `GET /window/<hwnd>.jpg`, `STATE.lol` and four new caps (see docs/protocol.md)
- The server and the tray app rebuild the helper when its sources are newer than the executable, so a `git pull` no longer leaves an old helper running
- Socket.io ping interval and timeout are 5 s, so a suspended phone stops counting as foreground within about 10 s

## 2.0.0

- iOS client with dock pages, quick controls, touchpad with pinch to zoom, clipboard, files, capture and signature
- Dark glass design for landscape, eight backgrounds, clear, frosted and smoked glass
- PIN pairing with revocable tokens
- Native C# helper for audio, brightness, media, clipboard, screenshots and app icons
- Store (UWP) app discovery and icons
- Windows tray app with local panel
