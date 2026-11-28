-- Local deployment artifact only. All activation insertions must use this
-- function (or lock the same licenses row first), including older API versions.
-- Apply before deploying the corresponding Edge Function, and drain old writers.
begin;

-- Deliberately do not replace an existing function: its retained grants might
-- make a supposedly service-only RPC callable by another role.
create function public.activate_license_atomic(
  p_license_id uuid, p_owner uuid, p_hwid text
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_license public.licenses%rowtype;
  v_existing_count bigint;
  v_count bigint;
  v_created_at timestamptz;
begin
  if p_license_id is null or p_owner is null or p_hwid is null
     or p_hwid = '' or char_length(p_hwid) > 200 then
    raise exception 'invalid activation arguments';
  end if;

  -- Serialize all decisions for this license, including concurrent changes to
  -- its owner, status, expiry and maximum. Check expiry after acquiring the lock.
  select * into v_license from public.licenses
    where id = p_license_id for update;
  if not found or v_license.owner is distinct from p_owner then
    return jsonb_build_object('result', 'license_not_found');
  end if;
  if v_license.status is distinct from 'active' then
    return jsonb_build_object('result', 'license_revoked');
  end if;
  if v_license.expires_at is not null and v_license.expires_at < clock_timestamp() then
    return jsonb_build_object('result', 'license_expired');
  end if;
  if v_license.max_activations is null or v_license.max_activations < 0 then
    raise exception 'invalid activation limit';
  end if;

  select count(*) into v_existing_count from public.license_activations
    where license_id = p_license_id and hwid = p_hwid;
  if v_existing_count > 1 then
    raise exception 'duplicate activation rows';
  end if;
  if v_existing_count = 1 then
    -- UPDATE takes a row lock against a concurrent deactivation. Missing rows
    -- and malformed existing data fail closed instead of returning success.
    update public.license_activations set last_seen = clock_timestamp()
      where license_id = p_license_id and hwid = p_hwid
      returning created_at into v_created_at;
    if not found or v_created_at is null then
      raise exception 'activation disappeared or has no creation time';
    end if;
    return jsonb_build_object('result', 'refreshed', 'created_at', v_created_at,
      'max_activations', v_license.max_activations, 'expires_at', v_license.expires_at);
  end if;

  select count(*) into v_count from public.license_activations where license_id = p_license_id;
  if v_count >= v_license.max_activations then
    return jsonb_build_object('result', 'activation_limit_reached',
      'activations', v_count, 'max_activations', v_license.max_activations);
  end if;

  insert into public.license_activations (license_id, hwid)
    values (p_license_id, p_hwid) returning created_at into v_created_at;
  if v_created_at is null then
    raise exception 'activation has no creation time';
  end if;
  update public.licenses set last_validated_at = clock_timestamp() where id = p_license_id;
  return jsonb_build_object('result', 'created', 'created_at', v_created_at,
    'max_activations', v_license.max_activations, 'expires_at', v_license.expires_at);
end;
$$;

revoke all on function public.activate_license_atomic(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.activate_license_atomic(uuid, uuid, text) to service_role;
commit;
