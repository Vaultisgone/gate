# Gate

Auth portal + developer console for an app or a server. Static files on GitHub Pages, identity and data on Supabase.

`index.html` is the door. `dashboard.html` is the console behind it.

## Surfaces

| Page | What it does |
|---|---|
| `index.html` | Sign in, create account, request a password reset |
| `reset.html` | Set a new password from the recovery email |
| `dashboard.html` | Console: overview, applications, users, notifications, API keys, licenses, downloads, search |
| `account.html` | Raw session view: user id, JWT, project config |

## Console features

- **Overview** — active sessions, total users, licenses, requests today; 7/14/30/90-day ranges; activity chart with Sessions / Users / Licenses / Blocks tabs; CSV export.
- **Applications** — create and delete apps; each app owns its keys.
- **API keys** — generate `gt_live_…` keys. The full key is shown once; only its SHA-256 hash and prefix reach the database. Revoke at any time.
- **Licenses** — issue `GT-XXXX-…` keys bound to an email and plan; revoke flips status without deleting history.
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
account.html / account.js    session inspector
common.js                    supabase client + helpers
config.js                    project URL + publishable key (public by design)
supabase/schema.sql          profiles, RLS, signup trigger
supabase/dashboard.sql       apps, api_keys, licenses, events, RPC aggregates
```

## Data model

| Table | Owner-only RLS | Purpose |
|---|---|---|
| `profiles` | yes | one row per auth user, written by trigger |
| `apps` | yes | applications in the workspace |
| `api_keys` | yes | name, app, prefix, SHA-256 hash |
| `licenses` | yes | email, plan, key, status |
| `events` | yes | session / license / block / request telemetry |

`user_stats()` and `user_daily(days)` are security-definer SQL functions that return counts only — no rows, no emails.

## Access model (invite-only)

- `public.allowed_emails` is the door list. A trigger on `auth.users` rejects any email that is not on it, so open signup is dead even through the raw API.
- The auth page pre-checks `is_invited(email)` and shows a clean "ask an admin" message instead of a database error.
- The console re-checks on boot: a signed-in account that is no longer invited gets signed out and bounced to `/?denied=1`.
- Admins manage the list in **Workspace → Members** (add email + role, remove). `public.is_admin()` + RLS enforce that only admins can read or write invites.
- Seeded admins: `kael.test@example.com` (test account) and `mohammedirik444@gmail.com`. Remove the test account before real use.

## Token verification (server side)

```
GET https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json
```

Verify `iss` = `https://<project-ref>.supabase.co/auth/v1`, `aud` = `authenticated`, `exp` in the future. Fetch keys once, verify locally per request.

## API backend

Supabase Edge Function `api` — session validation, license activation with HWID binding, blocks, per-key rate limits. Full contract: [docs/api.md](docs/api.md).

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

- Email confirmation is **OFF** (`mailer_autoconfirm: true`) so signups get a session instantly. Before real launch: turn it on, configure SMTP.
- Site URL: `https://vaultisgone.github.io/gate/`; redirect allow-list includes `http://localhost:8123/**` for local work.
- Signup rate limits are per-IP, on by default.

## Deploy

Pages serves `main` at the repo root. Push and it rebuilds.

```bash
git push
```

Live: https://vaultisgone.github.io/gate/

## Local preview

```bash
npx http-server . -p 8123
```
