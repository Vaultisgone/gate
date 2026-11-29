# Vault Auth SDK

v1.0.0 · connects a desktop app, cheat, or web app to the Vault license server.

## Install

Download the bundle from **Console → Downloads**, or directly:

```
https://vault-studio-tau.vercel.app/sdk/downloads/vault-sdk-1.0.0.zip
```

It contains the JS tarball, Python wheel, C# sources, C++ headers, and the
protection guide. Step-by-step: [install.md](install.md).

The SDK is a thin wrapper over:

```
POST /license/activate
POST /license/validate
POST /license/deactivate
```

Base URL:

```
https://hyakyjnxbealzwzsvfez.supabase.co/functions/v1/api
```

## Before you code

1. Open the console → **Applications** and create a product.
2. Open **API keys** and create a key for that product. Copy the `gt_live_…` value.
3. Open **Licenses** and issue a key for the same product.
4. Use a stable HWID for the machine. The SDK does not invent one.

The `gt_live_` key is app-scoped. It can only call license routes for its product, and it is rate-limited. It is still extractable from a shipped desktop app, so treat it as public and rely on the server-side license check.

## Agent CLI

Delegate a scoped token to a CLI or AI agent: [cli.md](cli.md).

```bash
node vault.mjs login --token vt_agent_…
node vault.mjs licenses list --json
```

## JavaScript

```js
import { VaultAuth } from "./vault-auth.js";

const auth = new VaultAuth({
  baseUrl: "https://hyakyjnxbealzwzsvfez.supabase.co/functions/v1/api",
  apiKey: "gt_live_REPLACE_ME",
  hwid: machineId(),
});

const activated = await auth.activate(licenseKey);
if (!activated.ok) {
  console.log(activated.error); // license_expired, hwid_blocked, ...
} else {
  console.log(activated.license.expiresAt);
}
```

Download: [vault-auth.js](javascript/vault-auth.js)

## Python

```python
from vault_auth import VaultAuth

auth = VaultAuth(
    "https://hyakyjnxbealzwzsvfez.supabase.co/functions/v1/api",
    "gt_live_REPLACE_ME",
    machine_id(),
)
result = auth.activate(license_key)
if not result.ok:
    print(result.error)
```

Download: [vault_auth.py](python/vault_auth.py)

## C#

```csharp
using VaultAuth;

using var auth = new VaultAuthClient(
    "https://hyakyjnxbealzwzsvfez.supabase.co/functions/v1/api",
    "gt_live_REPLACE_ME",
    machineId());

var result = await auth.ActivateAsync(licenseKey);
if (!result.Ok) Console.WriteLine(result.Error);
```

Download: [VaultAuth.cs](csharp/VaultAuth.cs)

## C++

Requires libcurl + nlohmann/json.

```cpp
#include "vault_auth.hpp"

vault_auth::client auth(
    "https://hyakyjnxbealzwzsvfez.supabase.co/functions/v1/api",
    "gt_live_REPLACE_ME",
    machine_id());

auto result = auth.activate(license_key);
if (!result.ok) {
  // result.error == "license_revoked", "ip_blocked", ...
}
```

Download: [vault_auth.hpp](cpp/vault_auth.hpp)

## Heartbeat

Call `validate` every few minutes while the app is open. Treat any non-OK result as a lock:

```js
setInterval(async () => {
  const check = await auth.validate(licenseKey);
  if (!check.ok) lockProtectedFeatures(check.error);
}, 120_000);
```

The server checks expiry, revocation, HWID, IP, user and app blocks on every call.

## Errors

| code | meaning |
|---|---|
| `missing_license` | empty license key |
| `license_not_found` | wrong key or wrong product |
| `license_revoked` | owner revoked it |
| `license_expired` | past `expires_at` |
| `not_activated` | this HWID has no slot |
| `activation_limit_reached` | all device slots are used |
| `hwid_blocked` / `ip_blocked` / `user_blocked` | block list hit |
| `rate_limited` | retry after the `Retry-After` header |
| `invalid_api_key` | deleted key, removed owner, or wrong product |
| `network_error` / `timeout` | no trustworthy answer; fail closed |

## Protection

Encryption alone cannot stop a local binary from being dumped. The practical stack — packer, hardened build, release hygiene and server-side checks — is in [protection.md](protection.md).

## Protection MCP

Agents can run a real packer through the local `protect` MCP instead of clicking a GUI:

```text
detect_engines()                         # local Themida / VMProtect, signer, version
protect("themida", "app.exe", "app.packed.exe")
protect("vmprotect", "app.exe", "app.packed.exe", marker="license_check")
verify("app.exe", "app.packed.exe")      # exit codes, stdout, sections, string leaks
```

Install and config: [mcp/protect/README.md](mcp/protect/README.md). The packer binaries stay local; the MCP only invokes them.

## Security notes

- Never put a Supabase `service_role` key or the dashboard access code in an app.
- Do not cache a successful validation forever.
- HWIDs and IPs can be spoofed; this is licensing, not tamper-proof DRM.
- Use HTTPS outside localhost.
- Test with a real license before shipping.
