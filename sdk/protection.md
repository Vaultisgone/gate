# Vault protection

## What encryption can and cannot do

No client-side encryption makes a program impossible to reverse. If the CPU runs it, the code is in memory. A determined analyst can dump it. What you can do is make casual dumping expensive, remove easy strings and symbols, and keep the real authority on the server.

The strongest practical stack is:

1. **Server authority** — license and heartbeat checks that can revoke access.
2. **Native packer** — VMProtect, Themida, or Enigma.
3. **Hardened build** — no PDB, no source maps, modern compiler mitigations, code signing.
4. **Release hygiene** — private artifacts, hashes, version enforcement, per-customer tracing.
5. **Detection and response** — HWID/IP blocks, revoke, rotate.

## C++ / native

Use the header pair:

- [`cpp/vault_auth.hpp`](cpp/vault_auth.hpp) — license activate/validate/deactivate.
- [`cpp/vault_protect.hpp`](cpp/vault_protect.hpp) — compile-time string masking and debugger checks.

```cpp
#include "vault_auth.hpp"
#include "vault_protect.hpp"

int main() {
  VAULT_GUARD();

  auto key = VAULT_STRING("GT-....");
  vault_auth::client auth(API, APP_KEY, machine_id());
  auto result = auth.activate(key);
  if (!result.ok) return 1;
  // ...
}
```

`VAULT_STRING` stops plain `strings` output. `VAULT_GUARD` uses `IsDebuggerPresent`, `CheckRemoteDebuggerPresent`, and the PEB `BeingDebugged` byte. Both are speed bumps, not guarantees.

### Packer

Use **VMProtect** or **Themida** for the release build:

- Virtualize or mutate the license-check function and the integrity path.
- Enable string encryption and anti-debug.
- Strip/relocate imports where practical.
- Pack **after** signing? Sign the packed binary; do not ship the pre-pack artifact.
- Test every build against Windows Defender and your users' AV. Packers cause false positives.
- Keep an unpacked build only in your private release archive.

Enigma is a lighter option; it is not equivalent to VMProtect/Themida.

Do not use a leaked/cracked protector build. It sits directly in your release pipeline and can see every build you protect. Use a licensed copy, and verify the vendor checksum.

### VMProtect markers

Our header includes optional VMProtect markers:

```cpp
#include "vault_vmprotect.hpp"

VAULT_VMP_BEGIN("license_check");
auto result = auth.activate(key);
VAULT_VMP_END();
```

- `VAULT_VMP_BEGIN` virtualizes the block.
- `VAULT_VMP_MUTATE` mutates it (cheaper, for hot paths).
- `VAULT_VMP_ULTRA` uses ultra mode for the smallest critical branch.
- With no legitimate VMProtect SDK header present, all macros compile to no-ops.

Mark the license check, the string decode path, and the guard. Do not virtualize the whole app; it hurts size and performance. Enable VMProtect string encryption/import protection, remove debug info/paths, and sign the packed binary.

### Themida markers

A licensed Themida SDK also works:

```cpp
#include "vault_themida.hpp"

VAULT_THEMIDA_BEGIN();
auto result = auth.activate(key);
VAULT_THEMIDA_END();
```

- `VAULT_THEMIDA_BEGIN/END` — virtualize a block.
- `VAULT_THEMIDA_MUTATE_BEGIN/END` — mutation for hot code.
- `VAULT_THEMIDA_STR_BEGIN/END` — wrap literal strings for Themida's string encryption.

Use the official `ThemidaSDK.h`. With no Header present, the macros compile to no-ops. Do not use a leaked Themida build.

**Pick one protector.** Do not run VMProtect and Themida on the same binary. Pack after compiling, strip debug info, test the packed build against AV, and sign the final file.

### MSVC flags

Use a Release x64 build:

```
/O2 /GL /LTCG /GS /guard:cf /DYNAMICBASE /HIGHENTROPYVA /CETCOMPAT /Gy /Gw /utf-8 /DNDEBUG
```

- Do **not** ship `.pdb`, `.map`, `.lib`, or source archives.
- Build the PDB for your own crash triage, archive it privately, exclude it from the release ZIP.
- Sign the final executable with `signtool` (SHA-256 timestamped).
- Check headers with `dumpbin /headers` for `DYNAMIC_BASE`, `NX_COMPAT`, `GUARD_CF`.
- Avoid shipping debug logging, dev URLs, test keys, or admin endpoints.

## C# / .NET

.NET assemblies are easy to decompile. Use:

- **ConfuserEx2**, **Eazfuscator**, or **Dotfuscator** for release builds.
- **NativeAOT** (`<PublishAot>true</PublishAot>`) where the dependency stack allows it.
- `<PublishTrimmed>true</PublishTrimmed>`, `<DebugType>none</DebugType>`, no PDB in the release.
- Never store secrets or license logic solely in the assembly.
- `VaultProtect.Guard()` rejects obvious debuggers; it is not a substitute for an obfuscator.

## Web / JavaScript

The browser is fully inspectable.

- Minify and bundle release JS.
- Do not ship source maps, comments, API keys with broad scope, or admin logic.
- Keep entitlement checks server-side (RLS, Edge Functions).
- Treat the publishable key as public; never ship a `service_role` key.

## Agent automation

The `protect` MCP runs the vendor command line so an agent can protect and verify a build without touching the GUI.

```text
detect_engines()
protect("themida", "build/app.exe", "release/app.packed.exe")
protect("vmprotect", "build/app.exe", "release/app.packed.exe", marker="license_check")
verify("build/app.exe", "release/app.packed.exe")
```

Themida uses a local `.tmd` project with `/inputfile` and `/outputfile` overrides, so one project protects every build. VMProtect gets a generated `.vmp` project. `verify` runs both binaries with a good and a bad key and fails if exit codes or stdout differ.

The packer binaries stay on the build machine. The MCP finds them, reports their signer and version, and refuses to claim success when the output is missing. Setup: [mcp/protect/README.md](mcp/protect/README.md).

## Release pipeline

- Build in CI, not on a developer desktop.
- Store releases in private storage, never in the public repo.
- Compute SHA-256 for every artifact; publish the hash, not the artifact, in public.
- Deliver through short-lived signed URLs after a license check.
- Put the version in the build and enforce a **minimum version** server-side; old leaked builds should stop working.
- Keep a per-customer marker (license ID, build ID) so a leaked copy can be traced to an account.
- Rotate the app API key if it is abused; revoke the license and block the HWID/IP.

## Heartbeat

Activate once, then validate every few minutes:

```cpp
auto check = auth.validate(key);
if (!check.ok) {
  // license_expired, license_revoked, hwid_blocked, ip_blocked, update_required
  shutdown();
}
```

Do not cache a successful result forever. Do not make the client the only check.

## Honest limit

If a user can run the binary, they can eventually bypass a client-only check. The goal is to make the casual path annoying and to keep the account, license, and update authority on the server.
