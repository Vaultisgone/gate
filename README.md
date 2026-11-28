# Wall

A one-page, no-build website: static HTML/CSS/JS on GitHub Pages, data on Supabase.

Post a name and a message — it lands in Postgres, comes back over Realtime, and every other open tab sees it instantly.

## Files

```
index.html        the page
styles.css        all styling
app.js            supabase client, feed render, realtime feed
config.js         project URL + publishable key (generated, public by design)
supabase/schema.sql   table, RLS policies, realtime publication
```

## How the data path works

1. `app.js` inserts into `public.messages` with the **publishable** key.
2. RLS allows anon `select` and `insert` only — no update, no delete.
3. The table is in the `supabase_realtime` publication, so every client gets INSERT events pushed live.

## Deploy

```bash
gh repo create wall --public --source=. --push
gh api -X POST repos/{owner}/wall/pages -f source[branch]=main -f source[path]=/
```

Site lands at `https://<your-user>.github.io/wall/`.

Wait a minute after enabling Pages for the first build.

## Swap points

- **Look**: `styles.css`, all in one file, no framework.
- **Copy/branding**: `index.html` — masthead, tagline, footer.
- **Message shape**: change the `check (...)` limits in `supabase/schema.sql` and the `maxlength` attributes in `index.html` together.
- **Different table**: `app.js` — the `.from("messages")` calls and the realtime `table:` value.

## Keys

`config.js` holds the URL and the publishable key. That key is safe to ship — RLS is the gate, not secrecy.

The `service_role` / `sb_secret_...` key must never appear in this repo. It bypasses RLS.

## Local preview

Any static server works, because Pages serves the same files:

```bash
npx http-server . -p 8080
# or
python -m http.server 8080
```
