# Gate

Auth portal + developer console for software licensing. Static files on Vercel, identity and data on Supabase.

`index.html` is the door. `dashboard.html` is the console behind it.

## Surfaces

| Page | What it does |
|---|---|
| `index.html` | Discord sign-in, private access code, email recovery, password reset |
| `reset.html` | Set a new password from the recovery email |
| `dashboard.html` | Console: overview, applications, users, notifications, API keys, licenses, downloads, search |
| `account.html` | Account details and sign out; no session token is displayed |

## Console features

- **Overview** — active sessions, total users, licenses, requests today; 7/14/30/90-day ranges; activity chart with Sessions / Users / Licenses / Blocks tabs; CSV export.
- **Applications** — create and delete products; each app owns its keys and licenses.
- **API keys** — generate `gt_live_…` keys. The full key is shown once; only its SHA-256 hash and prefix reach the database. Revoke at any time.
- **Licenses** — issue `GT-XXXX-…` keys bound to one product, email, plan, duration and device-slot limit. Copy the key, edit expiry, inspect devices, reset slots, revoke, or restore without deleting history.
- **Blocks** — ban an individual HWID or IP from a license device list or the Blocks page, then unblock it there. Blocked devices fail session validation, activation and license validation.
- **Users** — aggregate signups only, via a security-definer function. Row-level security keeps profile rows private to their owner.
- **Notifications** — event stream: sign-ins, licenses issued, blocks, requests.
- **Search** — Ctrl/⌘ + K palette over navigation and applications.
- **Session menu** — copy bearer token, account page, sign out.

Code protection, the Discord bot, suggestions and tickets are honest stubs: they need external services (build pipeline, bot hosting, mailbox) that this repo does not pretend to run.

## Files

```
index.html / index.js        auth gate
reset.html / reset.js        password recovery
dashboard.html               console shell
dashboard.js                 router, views, modals, charts, search
dashboard.css                console styling
account.html / account.js    account details and sign out
common.js                    supabase client + helpers
config.js                    project URL + publishable key (public by design)
supabase/schema.sql          profiles, RLS, signup trigger
supabase/dashboard.sql       apps, api_keys, licenses, events, RPC aggregates
```

## Data model

| Table | Owner-only RLS | Purpose |
|---|---|---|
| `profiles` | yes | one row per auth user, written by trigger |
| `apps` | yes | products in the workspace |
| `api_keys` | yes | name, app, prefix, SHA-256 hash |
| `licenses` | yes | app, email, plan, key, duration (`expires_at`), device limit, status |
| `license_activations` | yes, via license | HWID bindings and last-seen timestamps |
| `events` | yes | session / license / block / request telemetry |

`user_stats()` and `user_daily(days)` are security-definer SQL functions that return counts only — no rows, no emails.

## Access model

- Discord OAuth is the login. After Discord, the browser calls the `discord-gate` Edge Function with a fresh Discord provider token and the private access code.
- The function verifies the Supabase JWT, the Discord identity, the code, and the current session, then writes a **session-bound** grant. The grant expires after 12 hours.
- Every protected table has a restrictive `discord_gate_authorized()` policy. Knowing a Supabase URL and publishable key is not enough to read console data.
- `public.allowed_emails` remains the invite list. The signup trigger rejects an uninvited email, and the gate also re-checks current membership and confirmed email.
- Admins manage the list in **Workspace → Members** (add email + role, remove). Manual Discord linking is enabled for an existing account whose Discord email differs.
- `okounakilka@gmail.com` is the primary admin and owns the products. `mohammedirik444@gmail.com` is a backup admin. The old test account is not invited and owns no apps, keys, or licenses; its user row is preserved.

## Token verification (server side)

```
GET https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json
```

Verify `iss` = `https://<project-ref>.supabase.co/auth/v1`, `aud` = `authenticated`, `exp` in the future. Fetch keys once, verify locally per request.

## API backend

Supabase Edge Function `api` — session validation, product-scoped timed licenses, HWID binding, blocks, per-key rate limits. Contract: [docs/api.md](docs/api.md). Cheat/client integration: [docs/client-auth.md](docs/client-auth.md). Drop-in SDKs for JavaScript, Python, C# and C++: [sdk/README.md](sdk/README.md).

```
GET  /health
POST /session/validate
POST /license/activate
POST /license/validate
POST /license/deactivate
POST /license/reset
```

Deploy after edits:

```bash
supabase functions deploy api --remote=<project-ref> --no-verify-jwt --yes
```


## Project settings

- Email confirmation is **ON**. Custom SMTP is still required for reliable delivery in production.
- Site URL: `https://vault-studio-tau.vercel.app/`; redirect allow-list also includes the GitHub Pages path and `http://localhost:8123/**`.
- Discord OAuth is enabled; manual identity linking is enabled for accounts whose Discord email differs.
- Signup rate limits are per-IP, on by default.

## Deploy

Vercel is deployed with the CLI from the repo root; `supabase/` and docs are excluded by `.vercelignore`.

```bash
vercel deploy . --project vault-studio --scope <team> --prod
```

Live: https://vault-studio-tau.vercel.app/

## Local preview

```bash
npx http-server . -p 8123
```
