using System.Drawing.Imaging;
using System.Text;

namespace LocalDock.Helper;

internal static class WindowOps
{
    // The server reads the exception message as the error code (NOT_FOUND, MINIMIZED).
    private static Exception Gone() => new InvalidOperationException("NOT_FOUND");

    // UWP windows belong to ApplicationFrameHost; the real app owns the CoreWindow child.
    private static uint RealPid(IntPtr hwnd)
    {
        Native.GetWindowThreadProcessId(hwnd, out uint pid);
        if (!ProcessInfo.ExePath(pid).EndsWith("\\ApplicationFrameHost.exe", StringComparison.OrdinalIgnoreCase)) return pid;
        uint found = pid;
        Native.EnumChildWindows(hwnd, (child, _) =>
        {
            Native.GetWindowThreadProcessId(child, out uint childPid);
            if (childPid == pid) return true;
            found = childPid;
            return false;
        }, IntPtr.Zero);
        return found;
    }

    // The windows Alt+Tab would show, in Z-order (EnumWindows walks top first).
    public static List<Dictionary<string, object?>> List()
    {
        var rows = new List<Dictionary<string, object?>>();
        var described = new Dictionary<uint, (string Path, string Name)>();
        IntPtr foreground = Native.GetForegroundWindow();
        Native.EnumWindows((hwnd, _) =>
        {
            if (!Native.IsWindowVisible(hwnd) || Native.GetWindow(hwnd, 4) != IntPtr.Zero) return true;
            int ex = Native.GetWindowLong(hwnd, -20);
            if ((ex & 0x80) != 0 && (ex & 0x40000) == 0) return true;
            if (Native.DwmGetWindowAttribute(hwnd, 14, out int cloaked, 4) == 0 && cloaked != 0) return true;
            int length = Native.GetWindowTextLength(hwnd);
            if (length == 0) return true;
            var cls = new StringBuilder(64);
            Native.GetClassName(hwnd, cls, cls.Capacity);
            if (cls.ToString() == "Progman") return true;
            var title = new StringBuilder(length + 1);
            Native.GetWindowText(hwnd, title, title.Capacity);
            uint pid = RealPid(hwnd);
            if (!described.TryGetValue(pid, out (string Path, string Name) info))
            {
                ProcessInfo.Describe(pid, out string path, out string name);
                info = (path, name);
                described[pid] = info;
            }
            rows.Add(new Dictionary<string, object?>
            {
                ["hwnd"] = hwnd.ToInt64().ToString(),
                ["title"] = title.ToString(),
                ["pid"] = (int)pid,
                ["path"] = info.Path,
                ["app"] = info.Name,
                ["active"] = hwnd == foreground,
                ["minimized"] = Native.IsIconic(hwnd)
            });
            return true;
        }, IntPtr.Zero);
        return rows;
    }

    // Guards against hwnd reuse: the handle must still belong to the same process.
    private static void Require(IntPtr hwnd, uint pid)
    {
        if (!Native.IsWindow(hwnd) || RealPid(hwnd) != pid) throw Gone();
    }

    private static bool Focus(IntPtr hwnd)
    {
        if (Native.IsIconic(hwnd)) Native.ShowWindowAsync(hwnd, 9);
        uint foregroundThread = Native.GetWindowThreadProcessId(Native.GetForegroundWindow(), out _);
        uint me = Native.GetCurrentThreadId();
        bool attached = foregroundThread != 0 && foregroundThread != me && Native.AttachThreadInput(me, foregroundThread, true);
        Native.BringWindowToTop(hwnd);
        Native.SetForegroundWindow(hwnd);
        if (attached) Native.AttachThreadInput(me, foregroundThread, false);
        if (Native.GetForegroundWindow() == hwnd) return true;
        // A synthetic key event makes this process the last input source, which lifts the foreground lock.
        Native.keybd_event(0x12, 0, 0, UIntPtr.Zero);
        Native.SetForegroundWindow(hwnd);
        Native.keybd_event(0x12, 0, 2, UIntPtr.Zero);
        return Native.GetForegroundWindow() == hwnd;
    }

    // Async ShowWindow and PostMessage: a hung app or a "save changes?" dialog must not block the helper.
    // Close asks politely (WM_CLOSE); nothing is ever killed.
    public static void Act(IntPtr hwnd, uint pid, string op)
    {
        Require(hwnd, pid);
        bool ok = true;
        switch (op)
        {
            case "focus": ok = Focus(hwnd); break;
            case "minimize": Native.ShowWindowAsync(hwnd, 6); break;
            case "maximize": Native.ShowWindowAsync(hwnd, 3); break;
            case "restore": Native.ShowWindowAsync(hwnd, 9); break;
            case "close": ok = Native.PostMessage(hwnd, 0x10, IntPtr.Zero, IntPtr.Zero); break;
            default: ok = false; break;
        }
        if (!ok) throw new InvalidOperationException("window op refused");
    }

    // JPEG (base64) of the window, at most maxWidth wide. PW_RENDERFULLCONTENT (2) captures GPU-composed windows.
    public static string Shot(IntPtr hwnd, uint pid, int maxWidth)
    {
        Require(hwnd, pid);
        if (Native.IsIconic(hwnd)) throw new InvalidOperationException("MINIMIZED");
        if (!Native.GetWindowRect(hwnd, out Native.RECT r)) throw Gone();
        int width = r.Right - r.Left;
        int height = r.Bottom - r.Top;
        if (width <= 0 || height <= 0) throw Gone();
        using var bitmap = new Bitmap(width, height, PixelFormat.Format32bppArgb);
        using (Graphics g = Graphics.FromImage(bitmap))
        {
            IntPtr hdc = g.GetHdc();
            try
            {
                if (!Native.PrintWindow(hwnd, hdc, 2)) Native.PrintWindow(hwnd, hdc, 0);
            }
            finally
            {
                g.ReleaseHdc(hdc);
            }
        }
        return JpegTools.Scaled(bitmap, maxWidth, 70);
    }

    // x and y are 0..1 of the window rectangle, the same rectangle the frame image is taken from.
    public static void Tap(IntPtr hwnd, uint pid, double x, double y, bool right)
    {
        Aim(hwnd, pid, x, y, restore: true);
        Native.mouse_event(right ? 0x0008u : 0x0002u, 0, 0, 0, UIntPtr.Zero);
        Native.mouse_event(right ? 0x0010u : 0x0004u, 0, 0, 0, UIntPtr.Zero);
    }

    // Wheel notches at the point: positive scrolls up, negative down. Never restores a minimized window.
    public static void Scroll(IntPtr hwnd, uint pid, double x, double y, int notches)
    {
        Aim(hwnd, pid, x, y, restore: false);
        Native.mouse_event(0x0800u, 0, 0, unchecked((uint)(notches * 120)), UIntPtr.Zero);
    }

    // Brings the window forward when needed and puts the pointer on the 0..1 point of its rectangle.
    private static void Aim(IntPtr hwnd, uint pid, double x, double y, bool restore)
    {
        Require(hwnd, pid);
        bool wasMinimized = Native.IsIconic(hwnd);
        if (wasMinimized && !restore) throw new InvalidOperationException("MINIMIZED");
        if (wasMinimized || Native.GetForegroundWindow() != hwnd)
        {
            if (!Focus(hwnd)) throw new InvalidOperationException("focus refused");
            if (wasMinimized) Thread.Sleep(250);
        }
        if (!Native.GetWindowRect(hwnd, out Native.RECT r)) throw Gone();
        int px = r.Left + (int)Math.Round(x * Math.Max(0, r.Right - r.Left - 1));
        int py = r.Top + (int)Math.Round(y * Math.Max(0, r.Bottom - r.Top - 1));
        if (!Native.SetCursorPos(px, py)) throw new InvalidOperationException("tap refused");
    }
}
