# Gate API

Base URL:

```
https://hyakyjnxbealzwzsvfez.supabase.co/functions/v1/api
```

Auth: send the API key from the console as `Authorization: Bearer gt_live_…` or `x-api-key: gt_live_…`.

Every response is JSON with `ok` plus either data or `error`. Errors also carry the HTTP status that matters.

## Endpoints

### GET /health

Public. `{ "ok": true, "service": "gate-api", "time": "…" }`

### POST /session/validate

Verify a signed-in user's Supabase access token. Checks the block list.

```json
{ "access_token": "<user jwt>", "hwid": "optional-device-id" }
```

```json
{
  "ok": true,
  "app": { "id": "a36d…", "name": "vault" },
  "user": { "id": "9c24…", "email": "user@example.com" },
  "session": { "validated_at": "2026-11-28T19:46:03.546Z", "hwid": "…" },
  "rate": { "limit": 120, "used": 1, "reset_at": "…" }
}
```

### POST /license/activate

Bind a license key to a device. Re-calling with the same `hwid` refreshes it instead of consuming a slot.

```json
{ "key": "GT-ECEB-264C-E415-1201", "hwid": "machine-fingerprint" }
```

Returns `license` (plan, email, max_activations, expires_at) and `activation` (hwid, created_at). The license must belong to the API key’s application; legacy unassigned licenses remain usable by their owner’s keys.

### POST /license/validate

Confirm a license is active on this device.

```json
{ "key": "GT-…", "hwid": "machine-fingerprint" }
```

### POST /license/deactivate

Free the device slot.

```json
{ "key": "GT-…", "hwid": "machine-fingerprint" }
```

### POST /license/reset

Clear device bindings for a license. Omit `hwid` to reset every device, or send it to clear one.

```json
{ "key": "GT-…", "hwid": "machine-fingerprint" }
```

```json
{ "key": "GT-…" }
```

Returns `license`, `removed`, `scope` (`device` or `all`), and the original `hwid` when scoped to one device. Resetting does not revoke the license.

## Errors

| Status | error | Meaning |
|---|---|---|
| 400 | `missing_access_token` / `missing_key_or_hwid` | bad request body |
| 400 | `missing_license_key` / `invalid_license_key` / `invalid_hwid` | bad reset body |
| 401 | `invalid_api_key` | key unknown or deleted |
| 401 | `invalid_session` | user token expired or forged |
| 403 | `blocked` / `hwid_blocked` / `ip_blocked` / `user_blocked` | block list hit |
| 403 | `license_revoked` | license status is not active |
| 403 | `not_activated` | this hwid never activated |
| 404 | `license_not_found` | key does not exist |
| 409 | `activation_limit_reached` | `max_activations` exhausted |
| 410 | `license_expired` | `expires_at` in the past |
| 429 | `rate_limited` | per-key per-minute cap, see `Retry-After: 60` |

Rate limit defaults to 120 requests/minute per key (`api_keys.rate_limit_per_min`). Every call logs a `request` event and updates `last_used_at`, so the console shows live traffic.

Blocks are app-scoped and can target a `hwid`, an `ip`, or a `user_id`. The console’s **Blocks** page lists them and can remove them. Device license activations also store the last observed IP. IP bans are best-effort: a user behind a VPN or a shared address can evade or affect others.

## curl

```bash
BASE=https://hyakyjnxbealzwzsvfez.supabase.co/functions/v1/api
KEY=gt_live_…

curl -s $BASE/session/validate \
  -H "Authorization: Bearer $KEY" \
  -H "content-type: application/json" \
  -d '{"access_token":"'"$USER_JWT"'","hwid":"abc-123"}'

curl -s $BASE/license/activate \
  -H "Authorization: Bearer $KEY" \
  -H "content-type: application/json" \
  -d '{"key":"GT-ECEB-264C-E415-1201","hwid":"abc-123"}'
```

## Client pattern

```js
// 1. sign the user in through Supabase (this portal)
const { data: { session } } = await supabase.auth.signInWithPassword({ email, password });

// 2. validate the session against your app's API key
const res = await fetch(`${GATE}/session/validate`, {
  method: "POST",
  headers: { authorization: `Bearer ${GATE_KEY}`, "content-type": "application/json" },
  body: JSON.stringify({ access_token: session.access_token, hwid: await getHwid() }),
});

if (!res.ok) return lockOut(await res.json());
```

Keep the API key on the server, never in a shipped client. `hwid` should be stable across launches — a hashed machine id or install id.
