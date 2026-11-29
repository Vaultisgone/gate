// Vault Protect — C# / .NET speed bumps · v1.0.0
// .NET assemblies are inherently recoverable. Use a real obfuscator and,
// where possible, NativeAOT. This file only rejects obvious debuggers.
#nullable enable
using System;
using System.Diagnostics;
using System.Text;

namespace VaultAuth;

public static class VaultProtect
{
    public static void Guard()
    {
        if (Debugger.IsAttached ||
            Debugger.IsLogging() ||
            Environment.GetEnvironmentVariable("COR_ENABLE_PROFILING") == "1")
        {
            Environment.FailFast("Debugger detected.");
        }
    }

    // Simple per-string masking. It raises the cost of `strings`/dnSpy text
    // searches, but it is not encryption and does not stop a determined analyst.
    public static string Decode(string maskedBase64, byte key)
    {
        var bytes = Convert.FromBase64String(maskedBase64);
        for (var i = 0; i < bytes.Length; i++)
        {
            bytes[i] = (byte)(bytes[i] ^ key ^ (byte)(i * 17));
        }
        return Encoding.UTF8.GetString(bytes);
    }
}
