using System.Runtime.InteropServices;

namespace LocalDock.Helper;

[ComImport]
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IAudioEndpointVolume
{
    [PreserveSig] int RegisterControlChangeNotify(IntPtr notify);
    [PreserveSig] int UnregisterControlChangeNotify(IntPtr notify);
    [PreserveSig] int GetChannelCount(out uint count);
    [PreserveSig] int SetMasterVolumeLevel(float level, ref Guid context);
    [PreserveSig] int SetMasterVolumeLevelScalar(float level, ref Guid context);
    [PreserveSig] int GetMasterVolumeLevel(out float level);
    [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
    [PreserveSig] int SetChannelVolumeLevel(uint channel, float level, ref Guid context);
    [PreserveSig] int SetChannelVolumeLevelScalar(uint channel, float level, ref Guid context);
    [PreserveSig] int GetChannelVolumeLevel(uint channel, out float level);
    [PreserveSig] int GetChannelVolumeLevelScalar(uint channel, out float level);
    [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid context);
    [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}

[ComImport]
[Guid("D666063F-1587-4E43-81F1-B948E807363F")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IMMDevice
{
    [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object result);
}

[ComImport]
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IMMDeviceEnumerator
{
    [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
    [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
}

// Per-app sessions. The vtable order must match the SDK up to the last used method.
[ComImport]
[Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IAudioSessionManager2
{
    [PreserveSig] int GetAudioSessionControl(IntPtr groupId, int flags, out IntPtr control);
    [PreserveSig] int GetSimpleAudioVolume(IntPtr groupId, int flags, out IntPtr volume);
    [PreserveSig] int GetSessionEnumerator([MarshalAs(UnmanagedType.IUnknown)] out object enumerator);
}

[ComImport]
[Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IAudioSessionEnumerator
{
    [PreserveSig] int GetCount(out int count);
    [PreserveSig] int GetSession(int index, [MarshalAs(UnmanagedType.IUnknown)] out object session);
}

[ComImport]
[Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IAudioSessionControl2
{
    [PreserveSig] int GetState(out int state);
    [PreserveSig] int GetDisplayName(out IntPtr name);
    [PreserveSig] int SetDisplayName(IntPtr name, ref Guid context);
    [PreserveSig] int GetIconPath(out IntPtr path);
    [PreserveSig] int SetIconPath(IntPtr path, ref Guid context);
    [PreserveSig] int GetGroupingParam(out Guid param);
    [PreserveSig] int SetGroupingParam(ref Guid param, ref Guid context);
    [PreserveSig] int RegisterAudioSessionNotification(IntPtr notify);
    [PreserveSig] int UnregisterAudioSessionNotification(IntPtr notify);
    [PreserveSig] int GetSessionIdentifier(out IntPtr id);
    [PreserveSig] int GetSessionInstanceIdentifier(out IntPtr id);
    [PreserveSig] int GetProcessId(out uint pid);
    [PreserveSig] int IsSystemSoundsSession();
}

[ComImport]
[Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface ISimpleAudioVolume
{
    [PreserveSig] int SetMasterVolume(float level, ref Guid context);
    [PreserveSig] int GetMasterVolume(out float level);
    [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid context);
    [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}

internal static class Audio
{
    private static readonly Guid EnumeratorClsid = new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E");
    private static readonly Guid EndpointVolumeIid = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");

    internal static object Activate(Guid iid)
    {
        Type? type = Type.GetTypeFromCLSID(EnumeratorClsid);
        if (type == null) throw new InvalidOperationException("audio enumerator unavailable");
        object? instance = Activator.CreateInstance(type);
        if (instance == null) throw new InvalidOperationException("audio enumerator unavailable");
        var enumerator = (IMMDeviceEnumerator)instance;
        Marshal.ThrowExceptionForHR(enumerator.GetDefaultAudioEndpoint(0, 1, out IMMDevice device));
        Marshal.ThrowExceptionForHR(device.Activate(ref iid, 23, IntPtr.Zero, out object result));
        return result;
    }

    private static IAudioEndpointVolume Endpoint()
    {
        return (IAudioEndpointVolume)Activate(EndpointVolumeIid);
    }

    public static int GetVolume()
    {
        Marshal.ThrowExceptionForHR(Endpoint().GetMasterVolumeLevelScalar(out float level));
        return (int)Math.Round(level * 100f);
    }

    public static void SetVolume(int percent)
    {
        Guid context = Guid.Empty;
        Marshal.ThrowExceptionForHR(Endpoint().SetMasterVolumeLevelScalar(percent / 100f, ref context));
    }

    public static bool GetMute()
    {
        Marshal.ThrowExceptionForHR(Endpoint().GetMute(out bool muted));
        return muted;
    }

    public static void SetMute(bool mute)
    {
        Guid context = Guid.Empty;
        Marshal.ThrowExceptionForHR(Endpoint().SetMute(mute, ref context));
    }
}

// shortcut: default render endpoint only, enumerate all endpoints if a non-default device matters
internal static class AudioSessions
{
    private static readonly Guid ManagerIid = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");

    private static List<object> All()
    {
        var manager = (IAudioSessionManager2)Audio.Activate(ManagerIid);
        Marshal.ThrowExceptionForHR(manager.GetSessionEnumerator(out object enumeratorObject));
        var enumerator = (IAudioSessionEnumerator)enumeratorObject;
        Marshal.ThrowExceptionForHR(enumerator.GetCount(out int count));
        var list = new List<object>();
        for (int i = 0; i < count; i++)
        {
            if (enumerator.GetSession(i, out object session) == 0 && session != null) list.Add(session);
        }
        return list;
    }

    // Pid of a live, non-system session, or 0.
    private static uint PidOf(object session)
    {
        var control = (IAudioSessionControl2)session;
        if (control.GetState(out int state) != 0 || state == 2) return 0;
        if (control.IsSystemSoundsSession() == 0) return 0;
        if (control.GetProcessId(out uint pid) != 0) return 0;
        return pid;
    }

    // One row per pid: volume of the first session, muted only when every session is muted.
    public static List<Dictionary<string, object?>> Apps()
    {
        var rows = new Dictionary<uint, Dictionary<string, object?>>();
        foreach (object session in All())
        {
            uint pid = PidOf(session);
            if (pid == 0) continue;
            var volume = (ISimpleAudioVolume)session;
            if (volume.GetMasterVolume(out float level) != 0 || volume.GetMute(out bool muted) != 0) continue;
            if (rows.TryGetValue(pid, out Dictionary<string, object?>? row))
            {
                if (!muted) row["muted"] = false;
                continue;
            }
            ProcessInfo.Describe(pid, out string path, out string name);
            rows[pid] = new Dictionary<string, object?>
            {
                ["pid"] = (int)pid,
                ["name"] = name,
                ["path"] = path,
                ["volume"] = (int)Math.Round(level * 100f),
                ["muted"] = muted
            };
        }
        return rows.Values.ToList();
    }

    // volume and mute: -1 = unchanged. Applies to every session of the pid; NOT_FOUND when it has none.
    public static void Set(uint pid, int volume, int mute)
    {
        int changed = 0;
        Guid context = Guid.Empty;
        foreach (object session in All())
        {
            if (PidOf(session) != pid) continue;
            var target = (ISimpleAudioVolume)session;
            if (volume >= 0) Marshal.ThrowExceptionForHR(target.SetMasterVolume(volume / 100f, ref context));
            if (mute >= 0) Marshal.ThrowExceptionForHR(target.SetMute(mute == 1, ref context));
            changed++;
        }
        if (changed == 0) throw new InvalidOperationException("NOT_FOUND");
    }
}
