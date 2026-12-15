-- Admin RBAC on the server for the live admin RPCs (security review 2026-12-14 HIGH-1 / HIGH-2, finished 2026-12-15).
-- SANDBOX / STAGING ONLY. The same REVOKE on production needs GK's separate OK (it changes live grants, and the
-- live admin site admin.opurnota.app still calls these RPCs directly today).
--
-- Problem: the live admin RPCs only check public.is_admin(). A "viewer" or "support" staff member could call them
-- from the browser console and change rates, suspend accounts, credit wallets, pay withdrawals or send a message
-- to every user. The admin-web buttons were hidden, but the server did not stop it.
--
-- Fix (additive, live functions are NOT edited):
--   1. Checked wrapper RPCs: staff permission (admin_core.require) + reason + the unchanged live RPC + audit entry,
--      all in one transaction. admin_wallet_credit / admin_review_cash_checked (20261214030000) already exist.
--   2. admin_core.lock_live_admin_rpcs(): revokes EXECUTE on the live admin write RPCs (and the two queues that show
--      full payout account numbers) from authenticated, so only the wrappers can reach them. Called at the end of
--      this file. Read-only live RPCs (users, profile, summaries) stay as they are: every staff role has users.read.

-- 1. Wrappers ------------------------------------------------------------------------------------------------

create function public.admin_set_rate_checked(p_side text, p_media text, p_paisa integer, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('rates.manage');
  before_row public.cash_rates%rowtype;
  after_row public.cash_rates%rowtype;
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  select * into before_row from public.cash_rates where media = p_media for update;
  if not found then
    raise exception 'Unknown media' using errcode = '22023';
  end if;
  if p_side = 'customer' then
    perform public.admin_set_cash_rate(p_media, p_paisa);
  elsif p_side = 'listener' then
    perform public.admin_set_listener_rate(p_media, p_paisa);
  else
    raise exception 'Invalid rate side' using errcode = '22023';
  end if;
  select * into after_row from public.cash_rates where media = p_media;
  if after_row is not distinct from before_row then
    return;   -- same rate again: nothing changed, no audit entry
  end if;
  perform admin_core.write_audit(actor, 'rate.' || p_side || '_set', 'cash_rate', p_media, p_reason,
    jsonb_build_object('customer_paisa', before_row.customer_paisa, 'listener_paisa', before_row.listener_paisa),
    jsonb_build_object('customer_paisa', after_row.customer_paisa, 'listener_paisa', after_row.listener_paisa), 'rpc');
end;
$$;

create function public.admin_set_suspended_checked(p_user uuid, p_suspended boolean, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('users.manage');
  was boolean;
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  if p_user = actor then
    raise exception 'You cannot change your own account' using errcode = '42501';
  end if;
  was := exists (select 1 from support_private.closed_accounts where user_id = p_user);
  perform public.admin_set_account_suspended(p_user, p_suspended, btrim(p_reason));
  perform admin_core.write_audit(actor, case when p_suspended then 'account.suspend' else 'account.unsuspend' end,
    'profile', p_user::text, p_reason, jsonb_build_object('suspended', was), jsonb_build_object('suspended', p_suspended), 'rpc');
end;
$$;

create function public.admin_set_verified_checked(p_user uuid, p_verified boolean, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('users.manage');
  was boolean;
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  select is_verified into was from public.profiles where id = p_user;
  perform public.admin_set_user_verified(p_user, p_verified);
  if was is distinct from p_verified then
    perform admin_core.write_audit(actor, case when p_verified then 'account.verify' else 'account.unverify' end,
      'profile', p_user::text, p_reason, jsonb_build_object('verified', was), jsonb_build_object('verified', p_verified), 'rpc');
  end if;
end;
$$;

-- Deposit / withdrawal queue with full account numbers: finance permission.
create function public.admin_cash_requests_checked(p_kind text, p_offset integer default 0)
returns table(id uuid, user_id uuid, nickname text, paisa bigint, status text, method text, account text, ref text,
              due_on date, created_at timestamptz, total bigint)
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('payouts.read');
  return query select * from public.admin_cash_requests(p_kind, p_offset);
end;
$$;

-- Monthly listener gift tiers and award (money): tier = rates.manage, award = wallet.adjust. Preview stays read-only.
create function public.admin_cash_set_bonus_tier_checked(p_minutes integer, p_paisa integer, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare actor uuid := admin_core.require('rates.manage');
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  perform public.admin_cash_set_bonus_tier(p_minutes, p_paisa);
  perform admin_core.write_audit(actor, 'bonus.tier_set', 'bonus_tier', p_minutes::text, p_reason, null,
    jsonb_build_object('minutes', p_minutes, 'paisa', p_paisa), 'rpc');
end;
$$;

create function public.admin_cash_bonus_round_checked(p_month date, p_award boolean, p_reason text)
returns table(user_id uuid, nickname text, paid_seconds bigint, bonus_paisa bigint, awarded boolean)
language plpgsql security definer set search_path to '' as $$
declare actor uuid;
begin
  actor := admin_core.require(case when p_award then 'wallet.adjust' else 'payouts.read' end);
  if p_award and (nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500) then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  return query select * from public.admin_cash_bonus_round(p_month, p_award);
  if p_award then
    perform admin_core.write_audit(actor, 'bonus.award', 'bonus_round', p_month::text, p_reason, null,
      jsonb_build_object('month', p_month), 'rpc');
  end if;
end;
$$;

-- Message to every Guest / Listener: notices.manage.
create function public.admin_group_message_checked(p_group text, p_id uuid, p_body text, p_expected integer)
returns integer
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('notices.manage');
  sent integer;
begin
  sent := public.admin_group_message(p_group, p_id, p_body, p_expected);
  if p_id is not null and p_body is not null then
    perform admin_core.write_audit(actor, 'notice.group_message', 'group', p_group, 'group message',
      null, jsonb_build_object('request_id', p_id, 'recipients', sent, 'chars', char_length(p_body)), 'rpc');
  end if;
  return sent;
end;
$$;

-- Agora call provider keys: settings.manage.
create function public.admin_agora_settings_checked(p_app_id text, p_encrypted text, p_disable boolean, p_reason text)
returns table(app_id text, activated_at timestamptz)
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('settings.manage');
  changes boolean := p_app_id is not null or p_encrypted is not null or coalesce(p_disable, false);
begin
  if changes and (nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500) then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  return query select * from public.admin_agora_settings(p_app_id, p_encrypted, coalesce(p_disable, false));
  if changes then
    perform admin_core.write_audit(actor, 'settings.agora', 'agora', 'agora', p_reason, null,
      jsonb_build_object('app_id', p_app_id, 'disable', coalesce(p_disable, false)), 'rpc');
  end if;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.admin_set_rate_checked(text, text, integer, text)',
    'public.admin_set_suspended_checked(uuid, boolean, text)',
    'public.admin_set_verified_checked(uuid, boolean, text)',
    'public.admin_cash_requests_checked(text, integer)',
    'public.admin_cash_set_bonus_tier_checked(integer, integer, text)',
    'public.admin_cash_bonus_round_checked(date, boolean, text)',
    'public.admin_group_message_checked(text, uuid, text, integer)',
    'public.admin_agora_settings_checked(text, text, boolean, text)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- 2. Lock the live admin write RPCs ------------------------------------------------------------------------
-- A function so tests can re-apply it after re-loading the live grants (tests/current-live-parity/security.sql).
create function admin_core.lock_live_admin_rpcs() returns void
language plpgsql security definer set search_path to '' as $$
declare f text;
begin
  foreach f in array array[
    'public.admin_adjust_cash(uuid, uuid, bigint, text)',
    'public.admin_review_cash(uuid, text, text, text)',
    'public.admin_set_cash_rate(text, integer)',
    'public.admin_set_listener_rate(text, integer)',
    'public.admin_set_account_suspended(uuid, boolean, text)',
    'public.admin_set_account_closed(uuid, boolean)',
    'public.admin_set_user_blocked(uuid, boolean)',
    'public.admin_set_user_verified(uuid, boolean)',
    'public.admin_cash_set_bonus_tier(integer, integer)',
    'public.admin_cash_bonus_round(date, boolean)',
    'public.admin_group_message(text, uuid, text, integer)',
    'public.admin_agora_settings(text, text, boolean)',
    'public.admin_cash_requests(text, integer)',
    'public.admin_payout_queue(text, integer)',
    'public.admin_review_payout(uuid, text, text)',
    'public.admin_credit_user(uuid, integer, text, uuid)']
  loop
    if to_regprocedure(f) is not null then
      execute format('revoke execute on function %s from public, anon, authenticated', f);
    end if;
  end loop;
end;
$$;
revoke all on function admin_core.lock_live_admin_rpcs() from public, anon, authenticated;

select admin_core.lock_live_admin_rpcs();
