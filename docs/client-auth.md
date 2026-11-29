# Client license auth

Drop-in SDKs: [JavaScript / Python / C# / C++](../sdk/README.md). The raw HTTP flow below is the contract they wrap.

This is the flow your cheat uses:

1. Create an **application** in the console.
2. Create an **API key** for that application.
3. Issue a **license** for that application with a duration and device-slot limit.
4. The customer enters the license key in the cheat.
5. The cheat calls the API to activate and periodically validate it.

The API key is app-scoped. A license issued for `Fortnite external` cannot be validated with an API key from `vault`.

Base URL:

```
https://hyakyjnxbealzwzsvfez.supabase.co/functions/v1/api
```

## Activate once

```http
POST /license/activate
Authorization: Bearer gt_live_…
Content-Type: application/json

{ "key": "GT-XXXX-XXXX-XXXX-XXXX", "hwid": "stable-machine-id" }
```

- `200` — activated or refreshed on this device.
- `409` — every device slot is used.
- `403` — license revoked or blocked.
- `410` — license expired.
- `404` — wrong key, wrong app, or another owner’s license.

The response includes `license.expires_at` and `license.max_activations`.

## Heartbeat

Call this every few minutes while the cheat is open:

```http
POST /license/validate
Authorization: Bearer gt_live_…
Content-Type: application/json

{ "key": "GT-XXXX-XXXX-XXXX-XXXX", "hwid": "stable-machine-id" }
```

On any non-200, close the protected features. Do not trust a local cached “valid” flag forever.

## Reset a device

The dashboard can clear every device slot for a license. The customer can then reactivate on a new machine.

## C++ example

```cpp
#include <curl/curl.h>
#include <nlohmann/json.hpp>
#include <string>

static size_t write_body(void* data, size_t size, size_t count, void* out) {
  static_cast<std::string*>(out)->append(static_cast<char*>(data), size * count);
  return size * count;
}

// Do not ship a service-role key. This is the app-scoped gt_live_ key.
static const char* API = "https://hyakyjnxbealzwzsvfez.supabase.co/functions/v1/api";
static const char* APP_KEY = "gt_live_REPLACE_ME";

bool license_call(const std::string& path, const std::string& license,
                  const std::string& hwid, nlohmann::json& out) {
  CURL* curl = curl_easy_init();
  if (!curl) return false;

  const nlohmann::json body = {{"key", license}, {"hwid", hwid}};
  const std::string payload = body.dump();
  const std::string url = std::string(API) + path;
  const std::string auth = std::string("Authorization: Bearer ") + APP_KEY;
  std::string response;
  curl_slist* headers = nullptr;
  headers = curl_slist_append(headers, auth.c_str());
  headers = curl_slist_append(headers, "Content-Type: application/json");

  curl_easy_setopt(curl, CURLOPT_URL, url.c_str());
  curl_easy_setopt(curl, CURLOPT_POST, 1L);
  curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
  curl_easy_setopt(curl, CURLOPT_POSTFIELDS, payload.c_str());
  curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, write_body);
  curl_easy_setopt(curl, CURLOPT_WRITEDATA, &response);
  curl_easy_setopt(curl, CURLOPT_TIMEOUT, 15L);

  const CURLcode result = curl_easy_perform(curl);
  long status = 0;
  curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &status);
  curl_slist_free_all(headers);
  curl_easy_cleanup(curl);

  if (result != CURLE_OK) return false;
  try { out = nlohmann::json::parse(response); } catch (...) { return false; }
  return status == 200;
}

bool authenticate(const std::string& license, const std::string& hwid) {
  nlohmann::json response;
  if (!license_call("/license/activate", license, hwid, response)) return false;
  // Optional: read response["license"]["expires_at"] and display days left.
  return response.value("ok", false);
}
```

## C# example

```csharp
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

static readonly HttpClient Http = new();
const string Api = "https://hyakyjnxbealzwzsvfez.supabase.co/functions/v1/api";
const string AppKey = "gt_live_REPLACE_ME";

static async Task<bool> ActivateAsync(string license, string hwid)
{
    using var request = new HttpRequestMessage(HttpMethod.Post, $"{Api}/license/activate");
    request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", AppKey);
    request.Content = new StringContent(
        JsonSerializer.Serialize(new { key = license, hwid }),
        Encoding.UTF8, "application/json");

    using var response = await Http.SendAsync(request);
    if (!response.IsSuccessStatusCode) return false;

    using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
    return body.RootElement.TryGetProperty("ok", out var ok) && ok.GetBoolean();
}
```

## Limits you should know

- A shipped API key can be extracted. It only permits app-scoped license calls and is rate-limited, but it is not a secret. The license key is the customer credential.
- A HWID can be spoofed, and an IP ban is best-effort: VPNs and shared addresses can evade or affect other users. This is standard software licensing, not tamper-proof DRM.
- Never put a Supabase `service_role` key or the private dashboard access code in the cheat.
- Use HTTPS only. Keep the API key in a server component if your product has one; for a pure desktop client, treat it as public and rely on server-side license checks.
- Revoking a license or letting it expire takes effect on the next validation call.
