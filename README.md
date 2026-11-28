# Gate

An auth portal for an app or a server. Static files on GitHub Pages, identity on Supabase.

Sign up, sign in, get a session, hold a protected account page, reset a password.

## Files

```
index.html      sign in / create account / request reset
account.html    protected page: identity + live session token
reset.html      set a new password (lands here from the recovery email)
styles.css      all styling
config.js       project URL + publishable key (public by design)
common.js       supabase client + shared helpers
index.js        auth form logic
account.js      session render, copy, sign out
reset.js        password update
supabase/schema.sql   profiles table, RLS, signup trigger
```

## How it works

- `supabase.auth.signUp` / `signInWithPassword` on the client.
- Sessions live in `localStorage` and auto-refresh; `account.html` hard-redirects to `/` when there is none.
- `auth.users` is managed by Supabase. A trigger writes a matching row into `public.profiles`, and RLS makes that row readable and updatable only by its owner.
- Password recovery: `resetPasswordForEmail` sends a link that lands on `reset.html`, where the client picks up the recovery session and calls `updateUser({ password })`.
- The session token on `account.html` is a JWT. Send it to your server as `Authorization: Bearer <token>`.

## Verifying tokens server-side

Supabase signs JWTs with rotating keys. Your server should fetch the JWKS once and verify local:

```
GET https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json
```

Check `iss` is `https://<project-ref>.supabase.co/auth/v1`, `aud` is `authenticated`, `exp` is in the future. Never verify by calling the auth server per request.

## Project settings that matter

In Supabase dashboard → Authentication:

- **Email confirmation is currently OFF** (`mailer_autoconfirm: true`) so signups get a session instantly. Before launch, turn it on and configure custom SMTP, or the built-in mailer will rate-limit you at a couple of messages per hour.
- **Site URL** and redirect allow-list are set in dashboard → Authentication → URL Configuration. Currently `http://localhost:8123` plus `https://mohammedirik.github.io/**`.
- Signup rate limits are per-IP and on by default.

## Deploy

```bash
gh repo create gate --public --source=. --push
gh api -X POST repos/{owner}/gate/pages -f 'source[branch]=main' -f 'source[path]=/'
```

Then set the Site URL to `https://<user>.github.io/gate/` in Supabase auth settings, or password-reset links will fall back to localhost.

## Local preview

Any static server, because Pages serves the same files:

```bash
npx http-server . -p 8123
```

`config.js` carries only the publishable key. Keep the `service_role` / `sb_secret_...` key out of this repo — it bypasses RLS.
