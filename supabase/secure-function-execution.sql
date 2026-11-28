-- Restrict security-definer RPCs to their actual callers. Trigger functions
-- remain executable by their owner when the database invokes the triggers.
begin;
revoke execute on function public.bump_rate(uuid, integer) from public, anon, authenticated;
grant execute on function public.bump_rate(uuid, integer) to service_role;
revoke execute on function public.is_invited(text) from public, anon;
grant execute on function public.is_invited(text) to authenticated;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
revoke execute on function public.user_stats() from public, anon;
grant execute on function public.user_stats() to authenticated;
revoke execute on function public.user_daily(integer) from public, anon;
grant execute on function public.user_daily(integer) to authenticated;
revoke execute on function public.enforce_allowlist() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
commit;
