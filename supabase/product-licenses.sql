-- Products and timed licenses: a license belongs to one application.
begin;

alter table public.licenses
  add column if not exists app_id uuid references public.apps(id) on delete set null;

create index if not exists licenses_owner_app_idx on public.licenses (owner, app_id);
create unique index if not exists licenses_key_uidx on public.licenses (key);

-- Owners may assign a license only to their own application. Null remains
-- valid for legacy licenses created before products existed.
drop policy if exists "licenses app owner insert" on public.licenses;
create policy "licenses app owner insert"
  on public.licenses as restrictive
  for insert to authenticated
  with check (
    app_id is null or exists (
      select 1 from public.apps a where a.id = app_id and a.owner = auth.uid()
    )
  );

drop policy if exists "licenses app owner update" on public.licenses;
create policy "licenses app owner update"
  on public.licenses as restrictive
  for update to authenticated
  using (
    app_id is null or exists (
      select 1 from public.apps a where a.id = app_id and a.owner = auth.uid()
    )
  )
  with check (
    app_id is null or exists (
      select 1 from public.apps a where a.id = app_id and a.owner = auth.uid()
    )
  );

commit;
