// The server's own latest window list. hwnds from the phone are only trusted if they appear here.
function createWinList({ platform, apps }) {
  let pids = new Map();

  async function refresh() {
    const rows = await platform.listWindows();
    pids = new Map(rows.map((r) => [String(r.hwnd), r.pid]));
    return rows.map((r) => ({
      hwnd: String(r.hwnd),
      title: r.title,
      app: r.app,
      icon: apps.exeIcon(r.path),
      active: Boolean(r.active),
      minimized: Boolean(r.minimized)
    }));
  }

  return {
    refresh,
    pid: (hwnd) => pids.get(hwnd),
    // One refresh on a miss, so a window opened after the client's last WINDOWS_GET still works.
    async ensure(hwnd) {
      if (!pids.has(hwnd)) await refresh();
      return pids.get(hwnd);
    }
  };
}

module.exports = { createWinList };
