# Install the Vault SDK

Bundle: `vault-sdk-1.0.0.zip`

## One command

PowerShell:

```powershell
Invoke-WebRequest "https://vault-studio-tau.vercel.app/sdk/downloads/vault-sdk-1.0.0.zip" -OutFile vault-sdk.zip
Expand-Archive vault-sdk.zip -DestinationPath vendor/vault-sdk
```

Bash:

```bash
curl -L https://vault-studio-tau.vercel.app/sdk/downloads/vault-sdk-1.0.0.zip -o vault-sdk.zip
unzip vault-sdk.zip -d vendor/vault-sdk
```

Then copy the files for your language.

## JavaScript

```bash
npm install ./vendor/vault-sdk/vault-studio-auth-1.0.0.tgz
```

or copy `javascript/vault-auth.js` into your project.

```js
import { VaultAuth } from "@vault-studio/auth";
```

## Python

```bash
pip install ./vendor/vault-sdk/vault_auth_sdk-1.0.0-py3-none-any.whl
```

or copy `python/vault_auth.py` next to your app.

```python
from vault_auth import VaultAuth
```

## C#

Copy these two files into your project:

- `csharp/VaultAuth.cs`
- `csharp/VaultProtect.cs`

```csharp
using VaultAuth;
```

## C++

Copy the `cpp/` folder somewhere on your include path. Link libcurl and
nlohmann/json, then:

```cpp
#include "vault_sdk.hpp"
```

This pulls in both license auth and the protection speed bumps.

## Configure

Create a product, an API key for that product, and a license in the console.
Use the same `gt_live_` key in the SDK.

```text
baseUrl: https://hyakyjnxbealzwzsvfez.supabase.co/functions/v1/api
apiKey:  gt_live_...
hwid:    stable machine or install id
```

Activate once at launch, validate every few minutes, and fail closed on any
non-OK result.

## Verify the download

The SHA-256 is published next to the archive:

```text
vault-sdk-1.0.0.sha256
```
