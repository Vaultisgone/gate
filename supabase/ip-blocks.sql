-- IP blocks and last-seen IP capture.
begin;

alter table public.blocks
  add column if not exists ip text check (ip is null or char_length(ip) between 2 and 64);

alter table public.license_activations
  add column if not exists last_ip text check (last_ip is null or char_length(last_ip) between 2 and 64);

create index if not exists blocks_app_ip_idx on public.blocks (app_id, ip);
create index if not exists blocks_app_hwid_idx on public.blocks (app_id, hwid);
create index if not exists blocks_app_user_idx on public.blocks (app_id, user_id);

commit;
