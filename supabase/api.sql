-- API backend: key limits, license activations, blocks, request counters.

alter table public.api_keys
  add column if not exists rate_limit_per_min int not null default 120;

create index if not exists api_keys_hash_idx on public.api_keys (hash);

alter table public.licenses
  add column if not exists max_activations int not null default 1,
  add column if not exists expires_at timestamptz,
  add column if not exists last_validated_at timestamptz;

create table if not exists public.license_activations (
  id uuid primary key default gen_random_uuid(),
  license_id uuid not null references public.licenses(id) on delete cascade,
  hwid text not null,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  unique (license_id, hwid)
);

alter table public.license_activations enable row level security;

drop policy if exists "activations owner select" on public.license_activations;
create policy "activations owner select"
  on public.license_activations for select
  using (exists (
    select 1 from public.licenses l
    where l.id = license_id and l.owner = auth.uid()
  ));

drop policy if exists "activations owner delete" on public.license_activations;
create policy "activations owner delete"
  on public.license_activations for delete
  using (exists (
    select 1 from public.licenses l
    where l.id = license_id and l.owner = auth.uid()
  ));

create table if not exists public.blocks (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.apps(id) on delete cascade,
  user_id uuid,
  hwid text,
  reason text,
  created_at timestamptz not null default now()
);

alter table public.blocks enable row level security;

drop policy if exists "blocks owner select" on public.blocks;
create policy "blocks owner select"
  on public.blocks for select
  using (exists (select 1 from public.apps a where a.id = app_id and a.owner = auth.uid()));

drop policy if exists "blocks owner insert" on public.blocks;
create policy "blocks owner insert"
  on public.blocks for insert
  with check (exists (select 1 from public.apps a where a.id = app_id and a.owner = auth.uid()));

drop policy if exists "blocks owner delete" on public.blocks;
create policy "blocks owner delete"
  on public.blocks for delete
  using (exists (select 1 from public.apps a where a.id = app_id and a.owner = auth.uid()));

create table if not exists public.rate_counters (
  key_id uuid not null references public.api_keys(id) on delete cascade,
  window_start timestamptz not null,
  count int not null default 0,
  primary key (key_id, window_start)
);

alter table public.rate_counters enable row level security;

-- atomic per-minute counter; service role only
create or replace function public.bump_rate(p_key uuid, p_limit int)
returns table (allowed boolean, used int, reset_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  w timestamptz := date_trunc('minute', now());
  c int;
begin
  insert into public.rate_counters as rc (key_id, window_start, count)
  values (p_key, w, 1)
  on conflict (key_id, window_start) do update set count = rc.count + 1
  returning rc.count into c;

  allowed := c <= p_limit;
  used := c;
  reset_at := w + interval '1 minute';
  return next;
end;
$$;

revoke all on function public.bump_rate(uuid, int) from anon, authenticated;
grant execute on function public.bump_rate(uuid, int) to service_role;
