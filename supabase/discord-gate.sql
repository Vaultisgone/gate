-- Discord + private access code gate.
-- Session-bound grants live in a private schema. Mutations are service-only.
begin;

create schema if not exists discord_gate_private;
revoke all on schema discord_gate_private from public, anon, authenticated;

create table if not exists discord_gate_private.settings (
  singleton boolean primary key default true check (singleton),
  generation bigint not null check (generation > 0)
);
insert into discord_gate_private.settings (singleton, generation)
values (true, 1)
on conflict (singleton) do nothing;

create table if not exists discord_gate_private.proofs (
  user_id uuid not null,
  session_id uuid not null,
  discord_id text not null check (discord_id ~ '^[0-9]{1,20}$'),
  expires_at timestamptz not null,
  primary key (user_id, session_id)
);

create table if not exists discord_gate_private.grants (
  user_id uuid not null,
  session_id uuid not null,
  discord_id text not null check (discord_id ~ '^[0-9]{1,20}$'),
  generation bigint not null,
  expires_at timestamptz not null,
  primary key (user_id, session_id)
);

create table if not exists discord_gate_private.counters (
  bucket text not null,
  window_start timestamptz not null,
  attempts integer not null,
  primary key (bucket, window_start)
);

alter table discord_gate_private.settings enable row level security;
alter table discord_gate_private.proofs enable row level security;
alter table discord_gate_private.grants enable row level security;
alter table discord_gate_private.counters enable row level security;
revoke all on all tables in schema discord_gate_private from public, anon, authenticated;

-- Increment the caller's fixed-window counters. Returns false when over limit.
create or replace function public.discord_gate_attempt(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  w timestamptz := date_trunc('minute', clock_timestamp());
  g integer;
  a integer;
begin
  if p_user is null then return false; end if;
  insert into discord_gate_private.counters as c values ('global', w, 1)
    on conflict (bucket, window_start) do update
      set attempts = least(c.attempts + 1, 1000000)
    returning attempts into g;
  insert into discord_gate_private.counters as c values ('user:' || p_user::text, w, 1)
    on conflict (bucket, window_start) do update
      set attempts = least(c.attempts + 1, 1000000)
    returning attempts into a;
  return g <= 100 and a <= 5;
end;
$$;

-- Bind a verified Discord identity to the current Supabase user and session.
create or replace function public.discord_gate_prove(p_user uuid, p_session uuid, p_discord text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_discord !~ '^[0-9]{1,20}$'
     or not exists (select 1 from auth.sessions s where s.id = p_session and s.user_id = p_user)
     or not exists (
       select 1 from auth.identities i
       where i.user_id = p_user and i.provider = 'discord' and i.provider_id = p_discord
     )
  then
    return false;
  end if;
  insert into discord_gate_private.proofs (user_id, session_id, discord_id, expires_at)
  values (p_user, p_session, p_discord, clock_timestamp() + interval '5 minutes')
  on conflict (user_id, session_id) do update
    set discord_id = excluded.discord_id, expires_at = excluded.expires_at;
  return true;
end;
$$;

-- Issue a session-bound grant only when a fresh proof exists.
create or replace function public.discord_gate_grant(p_user uuid, p_session uuid, p_generation bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  d text;
begin
  perform 1 from discord_gate_private.settings
    where singleton and generation = p_generation
    for share;
  if not found then return false; end if;

  if not exists (
    select 1
    from auth.users u
    join public.allowed_emails a on lower(a.email) = lower(u.email)
    where u.id = p_user and u.email_confirmed_at is not null
  ) then
    return false;
  end if;

  select p.discord_id into d
    from discord_gate_private.proofs p
    where p.user_id = p_user and p.session_id = p_session
      and p.expires_at > clock_timestamp()
    for update;
  if d is null
     or not exists (select 1 from auth.sessions s where s.id = p_session and s.user_id = p_user)
     or not exists (
       select 1 from auth.identities i
       where i.user_id = p_user and i.provider = 'discord' and i.provider_id = d
     )
  then
    return false;
  end if;

  delete from discord_gate_private.proofs
    where user_id = p_user and session_id = p_session;
  insert into discord_gate_private.grants
    (user_id, session_id, discord_id, generation, expires_at)
  values (p_user, p_session, d, p_generation, clock_timestamp() + interval '12 hours')
  on conflict (user_id, session_id) do update
    set discord_id = excluded.discord_id,
        generation = excluded.generation,
        expires_at = excluded.expires_at;
  return true;
end;
$$;

-- True only for a currently invited, confirmed account with a live
-- session-bound Discord grant for the JWT's session.
create or replace function public.discord_gate_authorized()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_current_member() and exists (
    select 1
    from discord_gate_private.grants g
    join discord_gate_private.settings x
      on x.singleton and x.generation = g.generation
    join auth.sessions s
      on s.id = g.session_id and s.user_id = g.user_id
    join auth.identities i
      on i.user_id = g.user_id and i.provider = 'discord' and i.provider_id = g.discord_id
    where g.user_id = auth.uid()
      and g.session_id::text = auth.jwt() ->> 'session_id'
      and g.expires_at > statement_timestamp()
  );
$$;

revoke all on function public.discord_gate_attempt(uuid) from public, anon, authenticated;
revoke all on function public.discord_gate_prove(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.discord_gate_grant(uuid, uuid, bigint) from public, anon, authenticated;
revoke all on function public.discord_gate_authorized() from public, anon;
grant execute on function public.discord_gate_attempt(uuid) to service_role;
grant execute on function public.discord_gate_prove(uuid, uuid, text) to service_role;
grant execute on function public.discord_gate_grant(uuid, uuid, bigint) to service_role;
grant execute on function public.discord_gate_authorized() to authenticated;

commit;
