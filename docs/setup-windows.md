# Windows setup

## Requirements

- Windows 10 or 11
- Node.js 18 or newer
- .NET SDK 10 (builds the helper and tray app)

## Tray app (recommended)

```bat
cd server
npm install
cd ..\desktop
build-desktop.bat
```

This builds `server\helper\bin\LocalDock.Helper.exe` and `desktop\bin\LocalDock.exe`, then starts the app. The app lives in the system tray. Right click it for *Open panel*, *Stop/Restart server*, *Start with Windows* and *Exit*. Exiting stops the server.

Build errors are written to `server\helper\build.log` and `desktop\build.log`.

## Console only

```bat
server\start-server.bat
server\stop-server.bat
```

The console prints the address and PIN.

## Updating

`git pull`, then start the tray app or `server\start-server.bat` as usual. The helper is rebuilt automatically when its sources are newer than `LocalDock.Helper.exe`; if you want to do it by hand run `server\build-helper.bat` and restart the server.

## Firewall

On first start Windows asks whether Node.js may accept connections. Allow **private networks**. If you missed the prompt, add an inbound rule for TCP port 3000 on the Private profile.

## Telegram (League ready check)

Optional. When a League ready check pops while your phone app is not in the foreground, a Telegram bot can message you with Accept and Decline buttons. The bot only answers the chat that paired with it.

1. In Telegram, talk to [@BotFather](https://t.me/BotFather), send `/newbot` and copy the bot token.
2. Create `%APPDATA%\LocalDock\telegram.json` with `{ "token": "<bot token>", "chatId": null }` and restart the server.
3. Open a private chat with your bot and send `/start <PIN>` (the PIN from the panel). The bot confirms, and the chat is saved in the same file.

The token stays on your PC and is never logged. Delete the file to turn Telegram off. If League runs as administrator and is not in `C:\Riot Games\League of Legends`, run the server as administrator too.

## Environment variables

| Variable | Meaning |
|---|---|
| `PORT` | Server port, default 3000 |
| `LOCALDOCK_PIN` | Fixed 6 digit PIN instead of a random one (testing) |
| `LOCALDOCK_DATA` | Data directory |
| `LOCALDOCK_DEV` | `1` runs with fake data on any OS |
| `LOCALDOCK_NOPANEL` | `1` does not open the panel in a browser |
