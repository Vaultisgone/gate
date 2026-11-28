-- Dashboard data model: everything scoped to the signed-in owner via RLS.

create table if not exists public.apps (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now()
);

alter table public.apps enable row level security;

drop policy if exists "apps owner select" on public.apps;
create policy "apps owner select" on public.apps for select using (owner = auth.uid());
drop policy if exists "apps owner insert" on public.apps;
create policy "apps owner insert" on public.apps for insert with check (owner = auth.uid());
drop policy if exists "apps owner update" on public.apps;
create policy "apps owner update" on public.apps for update using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists "apps owner delete" on public.apps;
create policy "apps owner delete" on public.apps for delete using (owner = auth.uid());

create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  app_id uuid references public.apps(id) on delete cascade,
  name text not null,
  prefix text not null,
  hash text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

alter table public.api_keys enable row level security;

drop policy if exists "keys owner select" on public.api_keys;
create policy "keys owner select" on public.api_keys for select using (owner = auth.uid());
drop policy if exists "keys owner insert" on public.api_keys;
create policy "keys owner insert" on public.api_keys for insert with check (owner = auth.uid());
drop policy if exists "keys owner delete" on public.api_keys;
create policy "keys owner delete" on public.api_keys for delete using (owner = auth.uid());

create table if not exists public.licenses (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  email text not null,
  plan text not null default 'standard',
  key text not null,
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_at timestamptz not null default now()
);

alter table public.licenses enable row level security;

drop policy if exists "licenses owner select" on public.licenses;
create policy "licenses owner select" on public.licenses for select using (owner = auth.uid());
drop policy if exists "licenses owner insert" on public.licenses;
create policy "licenses owner insert" on public.licenses for insert with check (owner = auth.uid());
drop policy if exists "licenses owner update" on public.licenses;
create policy "licenses owner update" on public.licenses for update using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists "licenses owner delete" on public.licenses;
create policy "licenses owner delete" on public.licenses for delete using (owner = auth.uid());

create table if not exists public.events (
  id bigint generated always as identity primary key,
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type text not null check (type in ('session', 'license', 'block', 'request')),
  meta jsonb,
  created_at timestamptz not null default now()
);

alter table public.events enable row level security;

drop policy if exists "events owner select" on public.events;
create policy "events owner select" on public.events for select using (owner = auth.uid());
drop policy if exists "events owner insert" on public.events;
create policy "events owner insert" on public.events for insert with check (owner = auth.uid());
drop policy if exists "events owner delete" on public.events;
create policy "events owner delete" on public.events for delete using (owner = auth.uid());

-- Aggregates over auth users. Security definer, counts only, no rows or emails leak.
create or replace function public.user_stats()
returns json
language sql
security definer
set search_path = public
as $$
  select json_build_object(
    'total', count(*),
    'last30', count(*) filter (where created_at > now() - interval '30 days')
  )
  from public.profiles;
$$;

revoke all on function public.user_stats() from anon;
grant execute on function public.user_stats() to authenticated;

create or replace function public.user_daily(p_days int)
returns table(day date, count int)
language sql
security definer
set search_path = public
as $$
  select date_trunc('day', created_at)::date as day, count(*)::int
  from public.profiles
  where created_at > now() - (p_days || ' days')::interval
  group by 1
  order by 1;
$$;

revoke all on function public.user_daily(int) from anon;
grant execute on function public.user_daily(int) to authenticated;
