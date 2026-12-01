using System.Diagnostics;
using System.Text;

namespace LocalDock.Helper;

internal static class ProcessInfo
{
    // PROCESS_QUERY_LIMITED_INFORMATION also works on elevated processes, where Process.MainModule throws.
    public static string ExePath(uint pid)
    {
        IntPtr handle = Native.OpenProcess(0x1000, false, pid);
        if (handle == IntPtr.Zero) return "";
        try
        {
            var sb = new StringBuilder(1024);
            uint size = 1024;
            return Native.QueryFullProcessImageName(handle, 0, sb, ref size) ? sb.ToString() : "";
        }
        finally
        {
            Native.CloseHandle(handle);
        }
    }

    // Display name: the exe's file description ("Google Chrome"), else the file or process name.
    public static void Describe(uint pid, out string path, out string name)
    {
        path = ExePath(pid);
        name = "";
        if (path != "")
        {
            try
            {
                name = FileVersionInfo.GetVersionInfo(path).FileDescription?.Trim() ?? "";
            }
            catch (Exception)
            {
                name = "";
            }
            if (name == "") name = Path.GetFileNameWithoutExtension(path);
            return;
        }
        try
        {
            using Process p = Process.GetProcessById((int)pid);
            name = p.ProcessName;
        }
        catch (Exception)
        {
            name = "pid " + pid;
        }
    }
}
