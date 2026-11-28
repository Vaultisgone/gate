-- Restrict console data to currently invited, email-confirmed accounts.
-- Existing permissive owner/admin policies continue to apply in addition.
begin;
create or replace function public.is_current_member()
returns boolean
language sql stable security definer
set search_path = pg_catalog
as $$
  select exists (
    select 1
    from auth.users u
    join public.allowed_emails a on lower(a.email) = lower(u.email)
    where u.id = auth.uid() and u.email_confirmed_at is not null
  );
$$;
revoke execute on function public.is_current_member() from public, anon;
grant execute on function public.is_current_member() to authenticated, service_role;

create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path = pg_catalog
as $$
  select public.is_current_member()
    and coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false);
$$;

create or replace function public.is_invited(p_email text)
returns boolean language sql stable security definer
set search_path = pg_catalog
as $$
  select public.is_current_member() and exists (
    select 1 from auth.users u
    where u.id = auth.uid() and lower(u.email) = lower(p_email)
  );
$$;

create or replace function public.user_stats()
returns json language sql security definer
set search_path = pg_catalog
as $$
  select json_build_object('total', count(*),
    'last30', count(*) filter (where created_at > now() - interval '30 days'))
  from public.profiles where public.is_current_member();
$$;

create or replace function public.user_daily(p_days integer)
returns table(day date, count integer) language sql security definer
set search_path = pg_catalog
as $$
  select date_trunc('day', created_at)::date as day, count(*)::int
  from public.profiles
  where public.is_current_member()
    and created_at > now() - (least(greatest(p_days, 1), 365) || ' days')::interval
  group by 1 order by 1;
$$;

do $$
declare t text;
begin
  foreach t in array array['allowed_emails', 'api_keys', 'apps', 'blocks',
    'events', 'license_activations', 'licenses', 'profiles']
  loop
    execute format('drop policy if exists %I on public.%I', 'current member required', t);
    execute format('create policy %I on public.%I as restrictive for all to authenticated using ((select public.is_current_member())) with check ((select public.is_current_member()))', 'current member required', t);
  end loop;
end $$;

-- The arbitrary-email invite probe is not needed by the client; current
-- membership is checked inside the Discord gate.
revoke all on function public.is_invited(text) from public, anon, authenticated;
grant execute on function public.is_invited(text) to service_role;

commit;
