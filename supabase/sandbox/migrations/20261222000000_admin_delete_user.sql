-- Permanent delete of ONE user (Guest/Listener). Touches only that user's rows.
-- Ledger/wallet rows and all finance totals stay exactly as they were; only personal data is erased. No refund.
create or replace function public.admin_delete_user_checked(p_user uuid, p_phone_confirm text, p_reason text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := admin_core.require('users.manage');
  prof record;
  v_cash bigint := 0;
  v_legacy bigint := 0;
  v_due bigint := 0;
  digits text;
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  if p_user = actor then raise exception 'You cannot delete your own account' using errcode = '42501'; end if;
  select p.id, p.role, p.phone into prof from public.profiles p where p.id = p_user for update;
  if not found then raise exception 'user_not_found' using errcode = 'P0002'; end if;
  if prof.role not in ('a', 'b') or exists (select 1 from admin_core.staff_roles s where s.user_id = p_user) then
    raise exception 'admin_account_protected' using errcode = '42501';
  end if;
  if prof.phone like 'deleted:%' then raise exception 'already_deleted' using errcode = '22023'; end if;
  digits := regexp_replace(coalesce(prof.phone, ''), '\D', '', 'g');
  if digits = '' or regexp_replace(coalesce(p_phone_confirm, ''), '\D', '', 'g') is distinct from digits then
    raise exception 'phone_mismatch' using errcode = '22023';
  end if;

  -- active work blocks the delete (finish first)
  if exists (select 1 from public.cash_dispatches d
             where (d.caller_id = p_user or d.listener_id = p_user)
               and (d.state = 'connected' or (d.state = 'ringing' and d.expires_at > now()))) then
    raise exception 'active_call' using errcode = '55000';
  end if;
  if exists (select 1 from booking.bookings b
             where (b.guest_id = p_user or b.listener_id = p_user) and b.status in ('confirmed', 'active')) then
    raise exception 'active_booking' using errcode = '55000';
  end if;

  -- money: NOTHING in the ledger/wallet/report totals changes. The balance stays frozen on the closed account
  -- (login removed, so it can never be spent or paid out) = forfeited, no refund. Amounts go to the audit entry.
  if exists (select 1 from payout.requests where listener_id = p_user and status in ('pending', 'approved'))
     or exists (select 1 from public.cash_requests where user_id = p_user and status in ('pending', 'approved')) then
    raise exception 'pending_payout' using errcode = '55000';
  end if;
  select coalesce(balance_paisa, 0) into v_cash from public.cash_wallets where user_id = p_user;
  v_cash := coalesce(v_cash, 0);
  select coalesce(sum(remaining_paisa), 0) into v_due from booking.dues where listener_id = p_user and status = 'open';
  select coalesce(balance, 0) into v_legacy from public.wallets where user_id = p_user;
  v_legacy := coalesce(v_legacy, 0);
  update public.cash_requests set account = null, ref = null where user_id = p_user;
  update public.topup_requests set sender_number = null, transaction_id = null where user_id = p_user;
  update payout.requests set account_name = 'deleted', account_number = 'deleted', bank_name = null, branch = null, routing_number = null where listener_id = p_user;
  delete from payout.accounts a where a.listener_id = p_user and not exists (select 1 from payout.requests r where r.account_id = a.id);
  update payout.accounts set account_name = 'deleted', account_number = 'deleted', bank_name = null, branch = null, routing_number = null, removed_at = coalesce(removed_at, now()) where listener_id = p_user;

  -- personal data and presence
  delete from public.support_messages where user_id = p_user;
  delete from public.support_threads where user_id = p_user;
  delete from public.presence where user_id = p_user;
  delete from public.listener_work_location where user_id = p_user;
  delete from native_push.devices where user_id = p_user;
  delete from native_push.presence_acks where user_id = p_user;
  delete from chat.conversations where guest_id = p_user or listener_id = p_user;
  delete from account_guard.phone_identities where user_id = p_user;   -- frees the phone for a new registration
  delete from account_guard.device_signals where user_id = p_user;
  delete from account_guard.age_attestations where user_id = p_user;
  delete from public.call_signals where sender_id = p_user or recipient_id = p_user;
  delete from public.call_requests where caller_id = p_user or listener_id = p_user;
  delete from support_private.admin_push_subscriptions where admin_id = p_user;

  update public.profiles set nickname = 'Deleted user', phone = 'deleted:' || p_user::text, avatar_url = null, is_verified = false where id = p_user;

  -- login removed: no identity, no session, banned forever; the row stays only to keep ledger links
  delete from auth.identities where user_id = p_user;
  delete from auth.sessions where user_id = p_user;
  delete from auth.mfa_factors where user_id = p_user;
  delete from auth.one_time_tokens where user_id = p_user;
  delete from auth.webauthn_credentials where user_id = p_user;
  update auth.users set email = null, phone = null, encrypted_password = null, email_change = '', phone_change = '',
    raw_user_meta_data = '{}'::jsonb, raw_app_meta_data = '{}'::jsonb, banned_until = 'infinity'
  where id = p_user;
  insert into support_private.closed_accounts (user_id, previous_ban, closure_ban, temporary)
  values (p_user, null, 'infinity', false)
  on conflict (user_id) do update set closure_ban = 'infinity', temporary = false;

  perform admin_core.write_audit(actor, 'account.delete', 'profile', p_user::text, btrim(p_reason),
    jsonb_build_object('role', prof.role),
    jsonb_build_object('deleted', true, 'forfeited_wallet_paisa', v_cash, 'open_due_paisa', v_due, 'forfeited_legacy_balance', v_legacy), 'rpc');
  return jsonb_build_object('ok', true, 'forfeited_wallet_paisa', v_cash);
end;
$$;
revoke all on function public.admin_delete_user_checked(uuid, text, text) from public, anon;
grant execute on function public.admin_delete_user_checked(uuid, text, text) to authenticated;
