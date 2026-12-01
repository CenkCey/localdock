# Troubleshooting

**The phone says "Not found" for my PC**
Same Wi-Fi? Guest networks often isolate devices from each other. Check the address in the PC panel and try it in the phone browser: `http://ADDRESS/hello` should return a small JSON.

**Connection times out**
Windows Firewall blocks Node.js. Allow it on the Private profile, and make sure the network is not marked Public.

**Wrong PIN, then locked**
Five wrong tries lock the source for a short time. Wait and retry. The PIN is shown in the panel.

**Volume, media or screenshots do nothing**
The helper did not build. Read `server\helper\build.log`. Make sure `dotnet --list-sdks` shows version 10.

**Antivirus flags the helper**
The helper is built locally from the sources in `server/helper`, but it is not code signed. Review the sources and add an exclusion for the `server\helper\bin` folder if you trust them.

**The tray panel shows an error**
Run `desktop\build-desktop.bat` again, which also stops old processes. The server log is `server\server-desktop.log`.

**Apps are missing in the app list**
Open Menu, then Apps, and tap the rescan button. Store apps are listed from the Start menu.

**iPhone shows a local network error**
Settings, Privacy and Security, Local Network, enable LocalDock.

**No ready check card or Telegram message**
The server finds League by its process. If League runs as administrator, start the server as administrator too, or install League in the default folder. Telegram needs `telegram.json` (see [setup-windows.md](setup-windows.md#telegram-league-ready-check)) and a `/start <PIN>` from your chat.

**Window view is black or a window cannot be focused**
Exclusive fullscreen games and some protected video cannot be captured. Windows running as administrator ignore focus and clicks from a normal server.

**A feature from an update does nothing or the phone shows a timeout**
The helper is a compiled program. After `git pull`, the server and tray app rebuild it when its sources are newer; if that failed, an old helper keeps running and ignores new commands (mixer, windows, window view, scroll). Run `server\build-helper.bat` (or `desktop\build-desktop.bat`), read `server\helper\build.log` if it fails, and restart the server.
