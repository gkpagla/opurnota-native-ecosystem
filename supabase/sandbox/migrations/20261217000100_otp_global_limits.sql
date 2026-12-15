-- Registration OTP: SMS pumping guard (security review 2026-12-15, docs/security/2026-12-15-payout-auth-review.md).
-- SANDBOX / STAGING ONLY. Follows 20261216000000_account_guard.sql (not edited: staging tracks file checksums).
-- Adds an hourly cap for all registration codes and a lower one for international numbers, so rotating
-- phone numbers cannot run up the SMS bill. Admin can change both (settings.manage, reason, audit).
-- Replaces only sandbox functions account_guard.otp_issue and public.admin_account_guard_update_settings.

alter table account_guard.settings
  add column otp_max_global_hour integer not null default 300 check (otp_max_global_hour between 10 and 5000),
  add column otp_max_intl_hour integer not null default 20 check (otp_max_intl_hour between 0 and 500);

create or replace function account_guard.otp_issue(p_identity text, p_role text, p_device_hash text)
returns table(challenge_id uuid, code text, expires_at timestamptz)
language plpgsql security definer set search_path to '' as $$
declare
  r text := account_guard.norm_role(p_role);
  kind text := account_guard.identity_kind(p_identity);
  s account_guard.settings;
  dh text := case when p_device_hash ~ '^[0-9a-f]{64}$' then p_device_hash end;
  last_at timestamptz;
  new_id uuid := gen_random_uuid();
  new_code text;
begin
  select * into s from account_guard.settings;
  if not account_guard.otp_active(r) then
    raise exception 'otp_disabled' using errcode = '22023';
  end if;
  if kind is null then raise exception 'invalid_phone' using errcode = '22023'; end if;
  if kind = 'intl' and not account_guard.flag('auth.international_phone_enabled', r) then
    raise exception 'international_disabled' using errcode = '22023';
  end if;
  if account_guard.is_registered(p_identity) then raise exception 'already_registered' using errcode = '22023'; end if;

  delete from account_guard.otp_challenges c where c.created_at < now() - interval '2 days';

  select max(c.created_at) into last_at from account_guard.otp_challenges c where c.identity = p_identity;
  if last_at is not null and last_at > now() - make_interval(secs => s.otp_cooldown_seconds) then
    raise exception 'otp_cooldown' using errcode = '22023';
  end if;
  if (select count(*) from account_guard.otp_challenges c
      where c.identity = p_identity and c.created_at > now() - interval '1 day') >= s.otp_max_per_identity_day
     or (dh is not null and (select count(*) from account_guard.otp_challenges c
      where c.device_hash = dh and c.created_at > now() - interval '1 day') >= s.otp_max_per_device_day) then
    raise exception 'otp_daily_limit' using errcode = '22023';
  end if;
  -- SMS pumping guard (security review 2026-12-15): per-number limits do not stop someone who rotates
  -- numbers. Cap all codes per hour, and international codes (expensive, toll-fraud target) separately.
  perform pg_advisory_xact_lock(hashtextextended('account_guard.otp_issue', 0));
  if (select count(*) from account_guard.otp_challenges c where c.created_at > now() - interval '1 hour') >= s.otp_max_global_hour
     or (kind = 'intl' and (select count(*) from account_guard.otp_challenges c
          where c.created_at > now() - interval '1 hour' and c.identity like '00%') >= s.otp_max_intl_hour) then
    raise exception 'otp_busy' using errcode = '22023';
  end if;

  new_code := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
  insert into account_guard.otp_challenges(id, identity, role, device_hash, code_hash, expires_at)
  values (new_id, p_identity, r, dh, account_guard.sha256_hex(new_id::text || ':' || new_code),
          now() + make_interval(secs => s.otp_expiry_seconds));
  return query select new_id, new_code, now() + make_interval(secs => s.otp_expiry_seconds);
end;
$$;

create or replace function public.admin_account_guard_update_settings(p_settings jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('settings.manage');
  before_value jsonb := (select to_jsonb(s) - 'id' from account_guard.settings s);
  allowed text[] := array['otp_expiry_seconds', 'otp_cooldown_seconds', 'otp_max_per_identity_day',
                          'otp_max_per_device_day', 'otp_max_attempts', 'max_accounts_per_device', 'block_over_device_limit',
                          'otp_max_global_hour', 'otp_max_intl_hour'];
  k text;
begin
  if p_reason is null or length(btrim(p_reason)) < 5 then raise exception 'reason_required' using errcode = '22023'; end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then raise exception 'invalid_settings' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_settings) loop
    if not (k = any(allowed)) then raise exception 'unknown_setting:%', k using errcode = '22023'; end if;
  end loop;
  update account_guard.settings set
    otp_expiry_seconds       = coalesce((p_settings->>'otp_expiry_seconds')::integer, otp_expiry_seconds),
    otp_cooldown_seconds     = coalesce((p_settings->>'otp_cooldown_seconds')::integer, otp_cooldown_seconds),
    otp_max_per_identity_day = coalesce((p_settings->>'otp_max_per_identity_day')::integer, otp_max_per_identity_day),
    otp_max_per_device_day   = coalesce((p_settings->>'otp_max_per_device_day')::integer, otp_max_per_device_day),
    otp_max_attempts         = coalesce((p_settings->>'otp_max_attempts')::integer, otp_max_attempts),
    max_accounts_per_device  = coalesce((p_settings->>'max_accounts_per_device')::integer, max_accounts_per_device),
    block_over_device_limit  = coalesce((p_settings->>'block_over_device_limit')::boolean, block_over_device_limit),
    otp_max_global_hour      = coalesce((p_settings->>'otp_max_global_hour')::integer, otp_max_global_hour),
    otp_max_intl_hour        = coalesce((p_settings->>'otp_max_intl_hour')::integer, otp_max_intl_hour),
    updated_by = actor, updated_at = now();
  perform admin_core.write_audit(actor, 'account_guard.settings', 'account_guard_settings', 'settings', p_reason,
    before_value, (select to_jsonb(s) - 'id' from account_guard.settings s), 'rpc');
  return (select to_jsonb(s) - 'id' from account_guard.settings s);
end;
$$;

