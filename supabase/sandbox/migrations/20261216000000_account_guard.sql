-- Account guard: BD + international phone identity, 18+ record, registration OTP (admin switch,
-- default OFF), passkey/biometric switches, and duplicate/fake-account signals for admin review.
--
-- SANDBOX ONLY. Do not apply to production without GK's explicit approval for this migration.
-- Needs: 20261214000000_admin_foundation.sql (admin_core) and supabase/sandbox/v3 (growth.feature_flags).
--
-- Additive only:
-- * New schema account_guard, new public RPCs, three new rows in growth.feature_flags.
-- * One NEW trigger on auth.users (BEFORE INSERT). The live trigger on_auth_user_created and
--   public.handle_new_user() are not changed. With the default switches (OTP OFF, device limit
--   OFF) a Bangladesh `01…` signup from the live website passes through exactly as today.
-- * No live table, policy, grant or function is altered. Login (phone + PIN) is untouched.
--
-- Identity (see packages/shared-core/src/phone.ts):
--   Bangladesh    01XXXXXXXXX                -> 01XXXXXXXXX@kothabolar.app      (live, unchanged)
--   International +<cc><number>              -> 00<cc><number>@kothabolar.app  (new)
-- The two shapes never overlap, so no existing account can be shadowed.

begin;

create schema account_guard;
revoke all on schema account_guard from public, anon, authenticated;

-- Settings (one row) ----------------------------------------------------------------------------

create table account_guard.settings (
  id boolean primary key default true check (id),
  otp_expiry_seconds integer not null default 180 check (otp_expiry_seconds between 60 and 600),
  otp_cooldown_seconds integer not null default 60 check (otp_cooldown_seconds between 30 and 180),
  otp_max_per_identity_day integer not null default 5 check (otp_max_per_identity_day between 1 and 20),
  otp_max_per_device_day integer not null default 10 check (otp_max_per_device_day between 1 and 50),
  otp_max_attempts integer not null default 5 check (otp_max_attempts between 3 and 10),
  -- More accounts than this on one device = review flag for admin.
  max_accounts_per_device integer not null default 1 check (max_accounts_per_device between 1 and 10),
  -- OFF: only flag for review. ON: refuse new signups from a device already over the limit.
  block_over_device_limit boolean not null default false,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into account_guard.settings default values;

-- Phone identity per account (backstop: one number = one account, whatever format was typed) -----

create table account_guard.phone_identities (
  user_id uuid primary key references auth.users(id) on delete cascade deferrable initially deferred,
  identity text not null unique,
  e164 text not null unique,
  kind text not null check (kind in ('bd', 'intl')),
  created_at timestamptz not null default now()
);

create table account_guard.age_attestations (
  user_id uuid primary key references auth.users(id) on delete cascade deferrable initially deferred,
  birth_date date,
  confirmed_18 boolean not null,
  source text not null check (source in ('native', 'web', 'unknown')),
  created_at timestamptz not null default now()
);

-- Device signals: SHA-256 of a per-device id, never the raw id. Shared phones exist (family), so a
-- match is a review signal for admin, not an automatic ban.
create table account_guard.device_signals (
  user_id uuid not null references auth.users(id) on delete cascade deferrable initially deferred,
  device_hash text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  platform text not null check (platform in ('android', 'ios', 'web', 'unknown')),
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  seen_count integer not null default 1,
  primary key (user_id, device_hash)
);
create index device_signals_device_idx on account_guard.device_signals(device_hash);

create table account_guard.otp_challenges (
  id uuid primary key default gen_random_uuid(),
  identity text not null,
  role text not null check (role in ('a', 'b')),
  device_hash text,
  code_hash text not null,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  verified_at timestamptz,
  ticket_hash text unique,
  ticket_expires_at timestamptz,
  consumed_at timestamptz,
  consumed_by uuid
);
create index otp_challenges_identity_idx on account_guard.otp_challenges(identity, created_at desc);
create index otp_challenges_device_idx on account_guard.otp_challenges(device_hash, created_at desc);

create table account_guard.review_flags (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('shared_device')),
  device_hash text,
  user_ids uuid[] not null,
  status text not null default 'open' check (status in ('open', 'dismissed', 'confirmed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_by uuid,
  resolution_reason text
);
create unique index review_flags_open_device_idx on account_guard.review_flags(kind, device_hash) where status = 'open';

alter table account_guard.settings enable row level security;
alter table account_guard.phone_identities enable row level security;
alter table account_guard.age_attestations enable row level security;
alter table account_guard.device_signals enable row level security;
alter table account_guard.otp_challenges enable row level security;
alter table account_guard.review_flags enable row level security;

-- Feature switches (single flag store growth.feature_flags) ------------------------------------

-- Inserted only when the V3 growth schema is present; without it (or before it is applied) the
-- switches fall back to these same defaults in account_guard.flag().
do $flags$
begin
  if to_regclass('growth.feature_flags') is not null then
    insert into growth.feature_flags(key, enabled, allowed_roles, description, locked_off) values
      ('auth.international_phone_enabled', true,  array['a','b','admin'], 'Register and log in with an international (non-Bangladesh) phone number', false),
      ('auth.native_passkey_enabled',      false, array['a','b','admin'], 'Passkey login in the Android apps (needs assetlinks.json + Supabase passkey origin setup)', false),
      ('auth.biometric_quick_login',       true,  array['a','b','admin'], 'Fingerprint/face quick login in the apps (device-only, PIN kept in Android Keystore)', false)
    on conflict (key) do nothing;
  end if;
end
$flags$;

-- Helpers ---------------------------------------------------------------------------------------

create function account_guard.sha256_hex(p text) returns text
language sql immutable set search_path to '' as $$
  select encode(extensions.digest(p, 'sha256'), 'hex')
$$;

create function account_guard.identity_kind(p_identity text) returns text
language sql immutable set search_path to '' as $$
  select case
    when p_identity ~ '^01[0-9]{9}$' then 'bd'
    when p_identity ~ '^00[1-9][0-9]{6,14}$' and p_identity !~ '^00880' then 'intl'
    else null
  end
$$;

create function account_guard.identity_e164(p_identity text) returns text
language sql immutable set search_path to '' as $$
  select case account_guard.identity_kind(p_identity)
    when 'bd' then '+880' || substr(p_identity, 2)
    when 'intl' then '+' || substr(p_identity, 3)
  end
$$;

create function account_guard.identity_from_email(p_email text) returns text
language sql immutable set search_path to '' as $$
  select case when lower(split_part(p_email, '@', 2)) = 'kothabolar.app'
               and account_guard.identity_kind(split_part(p_email, '@', 1)) is not null
              then split_part(p_email, '@', 1) end
$$;

-- Flag for a role before sign-in (no user id, so only 100% rollout counts). Falls back to the
-- registry default when growth.feature_flags (V3) or the row is missing.
create function account_guard.flag(p_key text, p_role text) returns boolean
language plpgsql stable security definer set search_path to '' as $$
declare
  result boolean;
begin
  if to_regclass('growth.feature_flags') is not null then
    execute 'select growth.flag_on_for(f, null, $2) from growth.feature_flags f where f.key = $1'
      into result using p_key, p_role;
  end if;
  return coalesce(result, p_key in ('auth.international_phone_enabled', 'auth.biometric_quick_login'));
end;
$$;

create function account_guard.norm_role(p_role text) returns text
language sql immutable set search_path to '' as $$
  -- Same rule as public.handle_new_user: anything other than a/b becomes a.
  select case when lower(btrim(coalesce(p_role, ''))) in ('a', 'b') then lower(btrim(p_role)) else 'a' end
$$;

create function account_guard.is_registered(p_identity text) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from auth.users u where lower(u.email) = p_identity || '@kothabolar.app')
      or exists (select 1 from account_guard.phone_identities p
                 where p.identity = p_identity or p.e164 = account_guard.identity_e164(p_identity))
$$;

create function account_guard.under_18(p_birth date) returns boolean
language sql stable set search_path to '' as $$
  select p_birth > ((now() at time zone 'Asia/Dhaka')::date - interval '18 years')::date
$$;

create function account_guard.device_account_count(p_device_hash text) returns integer
language sql stable security definer set search_path to '' as $$
  select count(distinct user_id)::integer from account_guard.device_signals where device_hash = p_device_hash
$$;

-- Records a device for a user and opens (or widens) a review flag when the device is over the limit.
create function account_guard.note_device(p_user uuid, p_device_hash text, p_platform text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  lim integer := (select max_accounts_per_device from account_guard.settings);
  users uuid[];
begin
  if p_device_hash is null or p_device_hash !~ '^[0-9a-f]{64}$' then return; end if;
  insert into account_guard.device_signals(user_id, device_hash, platform)
  values (p_user, p_device_hash, case when p_platform in ('android', 'ios', 'web') then p_platform else 'unknown' end)
  on conflict (user_id, device_hash) do update
    set last_seen = now(), seen_count = account_guard.device_signals.seen_count + 1;

  select array_agg(distinct user_id order by user_id) into users
  from account_guard.device_signals where device_hash = p_device_hash;
  if cardinality(users) > lim then
    insert into account_guard.review_flags(kind, device_hash, user_ids)
    values ('shared_device', p_device_hash, users)
    on conflict (kind, device_hash) where status = 'open'
      do update set user_ids = excluded.user_ids, updated_at = now()
      where account_guard.review_flags.user_ids is distinct from excluded.user_ids;
  end if;
end;
$$;

-- SMS provider for registration OTP ------------------------------------------------------------
-- Admin enters the provider keys in the admin panel. Keys go to Supabase Vault (encrypted); the
-- admin panel and apps can never read them back (only a 4-character hint). Only the service role
-- (the registration-otp Edge Function) can read them. Without Vault (plain Postgres in tests) the
-- secret is kept in sms_provider.secret_local, which no client role can select.

create table account_guard.sms_provider (
  id boolean primary key default true check (id),
  provider text not null check (provider in ('ssl_wireless', 'bulksmsbd', 'twilio')),
  sender text not null check (char_length(sender) between 1 and 40),
  secret_ref uuid,
  secret_local text,
  key_hint text not null,
  configured_by uuid not null,
  configured_at timestamptz not null default now(),
  last_test_at timestamptz,
  last_test_ok boolean,
  check (secret_ref is not null or secret_local is not null)
);
alter table account_guard.sms_provider enable row level security;

create function account_guard.vault_available() returns boolean
language sql stable set search_path to '' as $$
  select to_regprocedure('vault.create_secret(text,text,text)') is not null
$$;

create function account_guard.sms_configured() returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from account_guard.sms_provider)
$$;

-- OTP is really ON only when Admin switched it ON *and* working SMS keys are saved (a successful
-- test SMS). Turning the flag ON from the generic flag page alone does nothing.
create function account_guard.otp_active(p_role text) returns boolean
language sql stable security definer set search_path to '' as $$
  select account_guard.flag('auth.registration_otp_enabled', p_role)
     and exists (select 1 from account_guard.sms_provider where last_test_ok)
$$;

-- Public, before sign-in ------------------------------------------------------------------------

-- What the registration/login screens need to know. Safe for anon: switches and limits only.
create function public.account_guard_public_config(p_role text default 'a') returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'international_enabled', account_guard.flag('auth.international_phone_enabled', account_guard.norm_role(p_role)),
    'otp_required',          account_guard.otp_active(account_guard.norm_role(p_role)),
    'passkey_enabled',       account_guard.flag('auth.native_passkey_enabled', account_guard.norm_role(p_role)),
    'biometric_enabled',     account_guard.flag('auth.biometric_quick_login', account_guard.norm_role(p_role)),
    'otp_expiry_seconds',    s.otp_expiry_seconds,
    'otp_cooldown_seconds',  s.otp_cooldown_seconds,
    'min_age',               18)
  from account_guard.settings s
$$;

-- Same checks the signup trigger enforces, so the app can show a clear message first
-- (Supabase Auth hides trigger errors behind "Database error saving new user").
create function public.account_guard_precheck(p_identity text, p_role text, p_birth_date date, p_device_hash text default null)
returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  r text := account_guard.norm_role(p_role);
  kind text := account_guard.identity_kind(p_identity);
  s account_guard.settings;
begin
  select * into s from account_guard.settings;
  if kind is null then return jsonb_build_object('ok', false, 'error', 'invalid_phone'); end if;
  if kind = 'intl' and not account_guard.flag('auth.international_phone_enabled', r) then
    return jsonb_build_object('ok', false, 'error', 'international_disabled');
  end if;
  if p_birth_date is null then return jsonb_build_object('ok', false, 'error', 'birth_date_required'); end if;
  if account_guard.under_18(p_birth_date) then return jsonb_build_object('ok', false, 'error', 'under_18'); end if;
  if account_guard.is_registered(p_identity) then return jsonb_build_object('ok', false, 'error', 'already_registered'); end if;
  if s.block_over_device_limit and p_device_hash ~ '^[0-9a-f]{64}$'
     and account_guard.device_account_count(p_device_hash) >= s.max_accounts_per_device then
    return jsonb_build_object('ok', false, 'error', 'device_limit');
  end if;
  return jsonb_build_object('ok', true, 'otp_required', account_guard.otp_active(r));
end;
$$;

-- Issues an OTP. Service role only: called by the registration-otp Edge Function, which sends the
-- SMS. The code never reaches the app from the database.
create function account_guard.otp_issue(p_identity text, p_role text, p_device_hash text)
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

  new_code := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
  insert into account_guard.otp_challenges(id, identity, role, device_hash, code_hash, expires_at)
  values (new_id, p_identity, r, dh, account_guard.sha256_hex(new_id::text || ':' || new_code),
          now() + make_interval(secs => s.otp_expiry_seconds));
  return query select new_id, new_code, now() + make_interval(secs => s.otp_expiry_seconds);
end;
$$;

-- PostgREST entry point for the Edge Function (service role key only; account_guard is not exposed).
create function public.account_guard_otp_issue_service(p_identity text, p_role text, p_device_hash text)
returns table(challenge_id uuid, code text, expires_at timestamptz)
language sql security invoker set search_path to '' as $$
  select * from account_guard.otp_issue(p_identity, p_role, p_device_hash)
$$;

-- Checks a code. Returns a one-time signup ticket (15 min) on success. Never raises for a wrong
-- code, so the attempt counter is saved.
create function public.account_guard_otp_verify(p_challenge_id uuid, p_code text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  c account_guard.otp_challenges;
  max_attempts integer := (select otp_max_attempts from account_guard.settings);
  ticket text;
begin
  select * into c from account_guard.otp_challenges where id = p_challenge_id for update;
  if not found or c.verified_at is not null then return jsonb_build_object('ok', false, 'error', 'invalid_challenge'); end if;
  if c.expires_at < now() then return jsonb_build_object('ok', false, 'error', 'expired'); end if;
  if c.attempts >= max_attempts then return jsonb_build_object('ok', false, 'error', 'too_many_attempts'); end if;
  update account_guard.otp_challenges set attempts = attempts + 1 where id = c.id;
  if coalesce(p_code, '') !~ '^[0-9]{6}$'
     or account_guard.sha256_hex(c.id::text || ':' || p_code) <> c.code_hash then
    return jsonb_build_object('ok', false, 'error', 'wrong_code', 'attempts_left', greatest(max_attempts - c.attempts - 1, 0));
  end if;
  ticket := encode(extensions.gen_random_bytes(32), 'hex');
  update account_guard.otp_challenges
     set verified_at = now(), ticket_hash = account_guard.sha256_hex(ticket), ticket_expires_at = now() + interval '15 minutes'
   where id = c.id;
  return jsonb_build_object('ok', true, 'ticket', ticket);
end;
$$;

-- Signup trigger (BEFORE INSERT on auth.users) ----------------------------------------------------

create function account_guard.on_auth_user_before_insert() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  ident text := account_guard.identity_from_email(new.email);
  kind text;
  r text;
  s account_guard.settings;
  birth date;
  dh text;
  ticket_row uuid;
begin
  if ident is null then
    -- Admin or other non-phone accounts: untouched. Phone-shaped emails that fail the format are refused.
    if lower(split_part(coalesce(new.email, ''), '@', 2)) = 'kothabolar.app' then
      raise exception 'invalid_phone_identity' using errcode = '22023';
    end if;
    return new;
  end if;
  kind := account_guard.identity_kind(ident);
  r := account_guard.norm_role(meta->>'role');
  select * into s from account_guard.settings;

  if kind = 'intl' and not account_guard.flag('auth.international_phone_enabled', r) then
    raise exception 'international_disabled' using errcode = '22023';
  end if;

  if (meta->>'birth_date') ~ '^\d{4}-\d{2}-\d{2}$' then
    begin birth := (meta->>'birth_date')::date; exception when others then birth := null; end;
  end if;
  if birth is not null and account_guard.under_18(birth) then
    raise exception 'under_18' using errcode = '22023';
  end if;

  if account_guard.otp_active(r) then
    update account_guard.otp_challenges
       set consumed_at = now(), consumed_by = new.id
     where ticket_hash = account_guard.sha256_hex(coalesce(meta->>'otp_ticket', ''))
       and identity = ident and consumed_at is null and ticket_expires_at > now()
    returning id into ticket_row;
    if ticket_row is null then raise exception 'otp_required' using errcode = '22023'; end if;
  end if;

  dh := case when (meta->>'device_hash') ~ '^[0-9a-f]{64}$' then meta->>'device_hash' end;
  if dh is not null and s.block_over_device_limit
     and account_guard.device_account_count(dh) >= s.max_accounts_per_device then
    raise exception 'device_limit' using errcode = '22023';
  end if;

  begin
    insert into account_guard.phone_identities(user_id, identity, e164, kind)
    values (new.id, ident, account_guard.identity_e164(ident), kind);
  exception when unique_violation then
    raise exception 'already_registered' using errcode = '23505';
  end;

  insert into account_guard.age_attestations(user_id, birth_date, confirmed_18, source)
  values (new.id, birth, birth is not null or coalesce((meta->>'age_confirmed')::boolean, false),
          case when meta->>'client' in ('native', 'web') then meta->>'client' else 'unknown' end);

  perform account_guard.note_device(new.id, dh, meta->>'platform');

  -- Keep private signup-only values out of auth metadata. International profiles show +E.164.
  new.raw_user_meta_data := meta - 'otp_ticket' - 'device_hash' - 'birth_date' - 'platform';
  if kind = 'intl' then
    new.raw_user_meta_data := new.raw_user_meta_data || jsonb_build_object('phone', account_guard.identity_e164(ident));
  end if;
  return new;
end;
$$;

create trigger account_guard_before_user_insert
before insert on auth.users
for each row execute function account_guard.on_auth_user_before_insert();

-- Signed-in ---------------------------------------------------------------------------------------

-- Apps call this after every login so admin can see shared-device accounts.
create function public.account_guard_record_device(p_device_hash text, p_platform text default 'android') returns void
language plpgsql security definer set search_path to '' as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_device_hash is null or p_device_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid_device' using errcode = '22023'; end if;
  perform account_guard.note_device(auth.uid(), p_device_hash, p_platform);
end;
$$;

-- Admin -------------------------------------------------------------------------------------------

create function public.admin_account_guard_flags(p_status text default 'open')
returns table(id bigint, kind text, status text, device_hash_prefix text, users jsonb,
              created_at timestamptz, updated_at timestamptz, resolution_reason text)
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('users.read');
  return query
  select f.id, f.kind, f.status, left(f.device_hash, 10),
         coalesce((select jsonb_agg(jsonb_build_object(
                     'id', p.id, 'nickname', p.nickname, 'role', p.role, 'phone', p.phone,
                     'created_at', p.created_at, 'blocked', support_private.is_blocked(p.id)) order by p.created_at)
                   from public.profiles p where p.id = any(f.user_ids)), '[]'::jsonb),
         f.created_at, f.updated_at, f.resolution_reason
  from account_guard.review_flags f
  where p_status is null or f.status = p_status
  order by f.updated_at desc
  limit 200;
end;
$$;

-- Dismiss (family phone, test device) or confirm (same person). Confirming does not ban anyone:
-- the admin suspends through the existing live suspend flow.
create function public.admin_account_guard_resolve(p_flag_id bigint, p_status text, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('users.manage');
  before_row account_guard.review_flags;
begin
  if p_status not in ('dismissed', 'confirmed') then raise exception 'invalid_status' using errcode = '22023'; end if;
  if p_reason is null or length(btrim(p_reason)) < 5 then raise exception 'reason_required' using errcode = '22023'; end if;
  select * into before_row from account_guard.review_flags where id = p_flag_id for update;
  if not found then raise exception 'flag_not_found' using errcode = 'P0002'; end if;
  if before_row.status <> 'open' then raise exception 'flag_already_resolved' using errcode = '22023'; end if;
  update account_guard.review_flags
     set status = p_status, resolved_by = actor, resolution_reason = btrim(p_reason), updated_at = now()
   where id = p_flag_id;
  perform admin_core.write_audit(actor, 'account_guard.flag_' || p_status, 'account_guard_flag', p_flag_id::text,
    p_reason, jsonb_build_object('status', before_row.status, 'user_ids', before_row.user_ids),
    jsonb_build_object('status', p_status), 'rpc');
end;
$$;

create function public.admin_account_guard_settings() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('users.read');
  return (select to_jsonb(s) - 'id' from account_guard.settings s);
end;
$$;

create function public.admin_account_guard_update_settings(p_settings jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('settings.manage');
  before_value jsonb := (select to_jsonb(s) - 'id' from account_guard.settings s);
  allowed text[] := array['otp_expiry_seconds', 'otp_cooldown_seconds', 'otp_max_per_identity_day',
                          'otp_max_per_device_day', 'otp_max_attempts', 'max_accounts_per_device', 'block_over_device_limit'];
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
    updated_by = actor, updated_at = now();
  perform admin_core.write_audit(actor, 'account_guard.settings', 'account_guard_settings', 'settings', p_reason,
    before_value, (select to_jsonb(s) - 'id' from account_guard.settings s), 'rpc');
  return (select to_jsonb(s) - 'id' from account_guard.settings s);
end;
$$;

-- Admin: SMS provider keys + OTP switch ----------------------------------------------------------

create function public.admin_sms_otp_status() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  p account_guard.sms_provider;
begin
  perform admin_core.require('settings.manage');
  select * into p from account_guard.sms_provider;
  return jsonb_build_object(
    'provider', p.provider, 'sender', p.sender, 'key_hint', p.key_hint,
    'configured', p.provider is not null, 'configured_at', p.configured_at,
    'last_test_at', p.last_test_at, 'last_test_ok', p.last_test_ok,
    'otp_switch_on', account_guard.flag('auth.registration_otp_enabled', 'a') or account_guard.flag('auth.registration_otp_enabled', 'b'),
    'otp_active', account_guard.otp_active('a') or account_guard.otp_active('b'),
    'vault', account_guard.vault_available());
end;
$$;

-- Saves (or replaces) the provider keys. Values are never returned or written to the audit log.
create function public.admin_sms_provider_save(p_provider text, p_keys jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('settings.manage');
  k jsonb := coalesce(p_keys, '{}'::jsonb);
  secret jsonb;
  sender text;
  main_key text;
  ref uuid := (select secret_ref from account_guard.sms_provider);
  v text;
begin
  if p_reason is null or length(btrim(p_reason)) < 5 then raise exception 'reason_required' using errcode = '22023'; end if;
  case p_provider
    when 'ssl_wireless' then
      secret := jsonb_build_object('api_token', btrim(k->>'api_token')); sender := btrim(k->>'sid'); main_key := secret->>'api_token';
    when 'bulksmsbd' then
      secret := jsonb_build_object('api_key', btrim(k->>'api_key')); sender := btrim(k->>'senderid'); main_key := secret->>'api_key';
    when 'twilio' then
      secret := jsonb_build_object('account_sid', btrim(k->>'account_sid'), 'auth_token', btrim(k->>'auth_token'));
      sender := btrim(k->>'from'); main_key := secret->>'auth_token';
    else raise exception 'invalid_provider' using errcode = '22023';
  end case;
  for v in select value from jsonb_each_text(secret) loop
    if v is null or char_length(v) < 6 or char_length(v) > 200 then raise exception 'invalid_keys' using errcode = '22023'; end if;
  end loop;
  if sender is null or char_length(sender) < 1 or char_length(sender) > 40 then raise exception 'invalid_sender' using errcode = '22023'; end if;

  if account_guard.vault_available() then
    if ref is null then
      execute 'select vault.create_secret($1, $2, $3)' into ref
        using secret::text, 'opurnota_sms_provider_' || replace(gen_random_uuid()::text, '-', ''), 'Opurnota registration OTP SMS keys';
    else
      execute 'select vault.update_secret($1, $2)' using ref, secret::text;
    end if;
  end if;

  insert into account_guard.sms_provider(id, provider, sender, secret_ref, secret_local, key_hint, configured_by, configured_at, last_test_at, last_test_ok)
  values (true, p_provider, sender, ref, case when ref is null then secret::text end, '…' || right(main_key, 4), actor, now(), null, null)
  on conflict (id) do update set provider = excluded.provider, sender = excluded.sender, secret_ref = excluded.secret_ref,
    secret_local = excluded.secret_local, key_hint = excluded.key_hint, configured_by = excluded.configured_by,
    configured_at = now(), last_test_at = null, last_test_ok = null;

  perform admin_core.write_audit(actor, 'account_guard.sms_keys_saved', 'sms_provider', p_provider, p_reason,
    null, jsonb_build_object('provider', p_provider, 'sender', sender, 'key_hint', '…' || right(main_key, 4)), 'rpc');
  return public.admin_sms_otp_status();
end;
$$;

-- Removes the keys. OTP stops at once (no keys = no OTP), and the switch is turned OFF too.
create function public.admin_sms_provider_clear(p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('settings.manage');
  ref uuid := (select secret_ref from account_guard.sms_provider);
begin
  if p_reason is null or length(btrim(p_reason)) < 5 then raise exception 'reason_required' using errcode = '22023'; end if;
  if ref is not null then execute 'delete from vault.secrets where id = $1' using ref; end if;
  delete from account_guard.sms_provider;
  if to_regclass('growth.feature_flags') is not null then
    execute 'update growth.feature_flags set enabled = false, updated_by = $1, updated_at = now() where key = $2'
      using actor, 'auth.registration_otp_enabled';
  end if;
  perform admin_core.write_audit(actor, 'account_guard.sms_keys_cleared', 'sms_provider', 'sms', p_reason, null, null, 'rpc');
end;
$$;

-- The OTP switch. ON needs saved keys that passed a test SMS. OFF = no OTP for anyone.
create function public.admin_registration_otp_set(p_enabled boolean, p_reason text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('flags.manage');
begin
  if p_reason is null or length(btrim(p_reason)) < 5 then raise exception 'reason_required' using errcode = '22023'; end if;
  if p_enabled and not exists (select 1 from account_guard.sms_provider where last_test_ok) then
    raise exception 'sms_not_ready' using errcode = '22023';
  end if;
  if to_regclass('growth.feature_flags') is null then raise exception 'flags_missing' using errcode = '55000'; end if;
  execute 'update growth.feature_flags set enabled = $1, kill_switch = false, updated_by = $2, updated_at = now() where key = $3'
    using p_enabled, actor, 'auth.registration_otp_enabled';
  perform admin_core.write_audit(actor, 'account_guard.registration_otp_' || case when p_enabled then 'on' else 'off' end,
    'feature_flag', 'auth.registration_otp_enabled', p_reason, null, jsonb_build_object('enabled', p_enabled), 'rpc');
  return public.admin_sms_otp_status();
end;
$$;

-- Edge Function only (service role): provider, sender and decrypted keys.
create function public.account_guard_sms_config_service() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  p account_guard.sms_provider;
  secret text;
begin
  select * into p from account_guard.sms_provider;
  if not found then return null; end if;
  if p.secret_ref is not null then
    execute 'select decrypted_secret from vault.decrypted_secrets where id = $1' into secret using p.secret_ref;
  else
    secret := p.secret_local;
  end if;
  return jsonb_build_object('provider', p.provider, 'sender', p.sender, 'keys', secret::jsonb);
end;
$$;

-- Edge Function only: result of an admin test SMS.
create function public.account_guard_sms_test_result_service(p_ok boolean) returns void
language sql security definer set search_path to '' as $$
  update account_guard.sms_provider set last_test_at = now(), last_test_ok = p_ok
$$;

-- Existing Bangladesh accounts: record their identity so a new +880 signup can never duplicate them.
insert into account_guard.phone_identities(user_id, identity, e164, kind, created_at)
select u.id, account_guard.identity_from_email(u.email),
       account_guard.identity_e164(account_guard.identity_from_email(u.email)),
       account_guard.identity_kind(account_guard.identity_from_email(u.email)), coalesce(u.created_at, now())
from auth.users u
where account_guard.identity_from_email(u.email) is not null
on conflict do nothing;

-- Grants ------------------------------------------------------------------------------------------

revoke all on all tables in schema account_guard from public, anon, authenticated;
revoke all on all functions in schema account_guard from public, anon, authenticated;
revoke all on function public.account_guard_public_config(text) from public;
revoke all on function public.account_guard_precheck(text, text, date, text) from public;
revoke all on function public.account_guard_otp_verify(uuid, text) from public;
revoke all on function public.account_guard_record_device(text, text) from public, anon;
revoke all on function public.admin_account_guard_flags(text) from public, anon;
revoke all on function public.admin_account_guard_resolve(bigint, text, text) from public, anon;
revoke all on function public.admin_account_guard_settings() from public, anon;
revoke all on function public.admin_account_guard_update_settings(jsonb, text) from public, anon;
grant execute on function public.account_guard_public_config(text) to anon, authenticated;
grant execute on function public.account_guard_precheck(text, text, date, text) to anon, authenticated;
grant execute on function public.account_guard_otp_verify(uuid, text) to anon, authenticated;
grant execute on function public.account_guard_record_device(text, text) to authenticated;
grant execute on function public.admin_account_guard_flags(text) to authenticated;
grant execute on function public.admin_account_guard_resolve(bigint, text, text) to authenticated;
grant execute on function public.admin_account_guard_settings() to authenticated;
grant execute on function public.admin_account_guard_update_settings(jsonb, text) to authenticated;
revoke all on function public.account_guard_otp_issue_service(text, text, text) from public, anon, authenticated;
revoke all on function public.admin_sms_otp_status() from public, anon;
revoke all on function public.admin_sms_provider_save(text, jsonb, text) from public, anon;
revoke all on function public.admin_sms_provider_clear(text) from public, anon;
revoke all on function public.admin_registration_otp_set(boolean, text) from public, anon;
revoke all on function public.account_guard_sms_config_service() from public, anon, authenticated;
revoke all on function public.account_guard_sms_test_result_service(boolean) from public, anon, authenticated;
grant execute on function public.admin_sms_otp_status() to authenticated;
grant execute on function public.admin_sms_provider_save(text, jsonb, text) to authenticated;
grant execute on function public.admin_sms_provider_clear(text) to authenticated;
grant execute on function public.admin_registration_otp_set(boolean, text) to authenticated;
grant execute on function public.account_guard_sms_config_service() to service_role;
grant execute on function public.account_guard_sms_test_result_service(boolean) to service_role;
grant usage on schema account_guard to service_role;
grant execute on function public.account_guard_otp_issue_service(text, text, text) to service_role;
grant execute on function account_guard.otp_issue(text, text, text) to service_role;

commit;
