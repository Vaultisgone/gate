-- Invite-only access: allowed_emails gates signup at the database level.

alter table public.profiles
  add column if not exists is_admin boolean not null default false;

create table if not exists public.allowed_emails (
  email text primary key,
  role text not null default 'member' check (role in ('member', 'admin')),
  note text,
  created_at timestamptz not null default now(),
  invited_by uuid
);

alter table public.allowed_emails enable row level security;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false);
$$;

revoke all on function public.is_admin() from anon;
grant execute on function public.is_admin() to authenticated;

drop policy if exists "admins read invites" on public.allowed_emails;
create policy "admins read invites" on public.allowed_emails for select using (public.is_admin());

drop policy if exists "admins insert invites" on public.allowed_emails;
create policy "admins insert invites" on public.allowed_emails for insert with check (public.is_admin());

drop policy if exists "admins update invites" on public.allowed_emails;
create policy "admins update invites" on public.allowed_emails for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admins delete invites" on public.allowed_emails;
create policy "admins delete invites" on public.allowed_emails for delete using (public.is_admin());

-- Pre-flight check for the auth page (boolean only, no row data).
create or replace function public.is_invited(p_email text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.allowed_emails
    where lower(email) = lower(p_email)
  );
$$;

grant execute on function public.is_invited(text) to anon, authenticated;

-- Hard gate: non-invited emails cannot become auth users at all.
create or replace function public.enforce_allowlist()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.allowed_emails
    where lower(email) = lower(new.email)
  ) then
    raise exception 'not_invited';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_allowlist on auth.users;
create trigger enforce_allowlist
  before insert on auth.users
  for each row execute function public.enforce_allowlist();

-- New profiles inherit admin rights from the invite role.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, is_admin)
  values (
    new.id,
    new.email,
    coalesce((select role = 'admin' from public.allowed_emails where lower(email) = lower(new.email)), false)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Seeds: primary owner and backup owner.
insert into public.allowed_emails (email, role, note)
values
  ('okounakilka@gmail.com', 'admin', 'primary owner'),
  ('mohammedirik444@gmail.com', 'admin', 'backup owner')
on conflict (email) do nothing;

update public.profiles
set is_admin = true
where lower(email) in ('okounakilka@gmail.com', 'mohammedirik444@gmail.com');
