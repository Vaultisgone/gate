-- Delegated access for CLI and AI agents. Tokens are hashed; scopes limit power.
begin;

create table if not exists public.agent_tokens (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  prefix text not null,
  hash text not null unique,
  scopes text[] not null default '{}',
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz
);

create index if not exists agent_tokens_owner_idx on public.agent_tokens (owner);
create index if not exists agent_tokens_hash_idx on public.agent_tokens (hash);

alter table public.agent_tokens enable row level security;

drop policy if exists "agent tokens owner select" on public.agent_tokens;
create policy "agent tokens owner select" on public.agent_tokens
  for select to authenticated using (owner = auth.uid());

drop policy if exists "agent tokens owner insert" on public.agent_tokens;
create policy "agent tokens owner insert" on public.agent_tokens
  for insert to authenticated with check (owner = auth.uid());

drop policy if exists "agent tokens owner update" on public.agent_tokens;
create policy "agent tokens owner update" on public.agent_tokens
  for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists "agent tokens owner delete" on public.agent_tokens;
create policy "agent tokens owner delete" on public.agent_tokens
  for delete to authenticated using (owner = auth.uid());

drop policy if exists "discord gate required" on public.agent_tokens;
create policy "discord gate required" on public.agent_tokens
  as restrictive for all to authenticated
  using ((select public.discord_gate_authorized()))
  with check ((select public.discord_gate_authorized()));

commit;
