using System.Diagnostics;
using System.Management;

namespace LocalDock.Helper;

internal static class LolOps
{
    // null when the League client is not running. The process check is cheap; WMI is only asked once it runs.
    // cmd is empty when WMI cannot read the command line (League elevated); the server then reads the lockfile.
    public static Dictionary<string, object?>? Find()
    {
        Process[] running = Process.GetProcessesByName("LeagueClientUx");
        bool found = running.Length > 0;
        foreach (Process p in running) p.Dispose();
        if (!found) return null;

        string cmd = "";
        try
        {
            using var searcher = new ManagementObjectSearcher("SELECT CommandLine FROM Win32_Process WHERE Name = 'LeagueClientUx.exe'");
            foreach (ManagementBaseObject item in searcher.Get())
            {
                cmd = item["CommandLine"] as string ?? "";
                item.Dispose();
                break;
            }
        }
        catch (Exception)
        {
            cmd = "";
        }
        return new Dictionary<string, object?> { ["cmd"] = cmd };
    }
}
