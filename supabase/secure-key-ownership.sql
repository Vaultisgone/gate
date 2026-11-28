-- A developer may bind keys only to their own applications.
begin;
drop policy if exists "key application owner required" on public.api_keys;
create policy "key application owner required" on public.api_keys
  as restrictive for insert to authenticated
  with check (
    app_id is null or exists (
      select 1 from public.apps a where a.id = api_keys.app_id and a.owner = auth.uid()
    )
  );
commit;
