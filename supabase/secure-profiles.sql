-- Profile rows are created by the auth trigger, not edited by clients.
-- In particular, is_admin must never be client-writable.
begin;
drop policy if exists "update own profile" on public.profiles;
revoke update on table public.profiles from public, anon, authenticated;
revoke update (id, email, created_at, is_admin) on public.profiles from public, anon, authenticated;
commit;
