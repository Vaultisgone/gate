-- Enforce the Discord + access-code gate on every protected application table.
-- Apply only after the owner has completed the new login flow once.
begin;

do $$
declare
  t text;
begin
  foreach t in array array[
    'allowed_emails', 'api_keys', 'apps', 'blocks', 'events',
    'license_activations', 'licenses', 'profiles'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', 'discord gate required', t);
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using ((select public.discord_gate_authorized())) with check ((select public.discord_gate_authorized()))',
      'discord gate required', t
    );
  end loop;
end $$;

-- The legacy public messages table is not used by the console. Keep its rows,
-- but stop anonymous reads/writes and require the gate for signed-in reads.
drop policy if exists "anyone can post" on public.messages;
drop policy if exists "messages are public" on public.messages;
drop policy if exists "gated members read messages" on public.messages;
create policy "gated members read messages" on public.messages
  for select to authenticated
  using ((select public.discord_gate_authorized()));
revoke all on public.messages from anon;

-- Security-definer dashboard RPCs bypass RLS; guard them explicitly.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.discord_gate_authorized()
    and coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false);
$$;

create or replace function public.user_stats()
returns json
language sql
security definer
set search_path = ''
as $$
  select json_build_object(
    'total', count(*),
    'last30', count(*) filter (where created_at > now() - interval '30 days')
  )
  from public.profiles
  where public.discord_gate_authorized();
$$;

create or replace function public.user_daily(p_days integer)
returns table(day date, count integer)
language sql
security definer
set search_path = ''
as $$
  select date_trunc('day', created_at)::date as day, count(*)::int
  from public.profiles
  where public.discord_gate_authorized()
    and created_at > now() - (least(greatest(p_days, 1), 365) || ' days')::interval
  group by 1
  order by 1;
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
revoke all on function public.user_stats() from public, anon;
grant execute on function public.user_stats() to authenticated;
revoke all on function public.user_daily(integer) from public, anon;
grant execute on function public.user_daily(integer) to authenticated;

-- The client no longer uses the arbitrary-email invite check. Current
-- membership is enforced inside discord_gate_authorized().
revoke all on function public.is_invited(text) from public, anon, authenticated;

commit;
