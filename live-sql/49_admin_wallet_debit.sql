-- Admin balance deduction (Guest or Listener). Additive: new function only; admin_adjust_cash is NOT touched.
-- wallet.adjust + reason (1-200) + idempotent on p_id + cannot go below zero (cash_post raises) + audit, one transaction.
create or replace function public.admin_wallet_debit(p_id uuid, p_user uuid, p_paisa bigint, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('wallet.adjust');
  reason text := btrim(p_reason);
begin
  if p_id is null or p_paisa is null or p_paisa not between 1 and 100000000
     or reason is null or char_length(reason) not between 1 and 200
     or not exists (select 1 from public.profiles where id = p_user and role in ('a','b')) then
    raise exception 'Invalid adjustment' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  if exists (select 1 from public.cash_ledger where source = p_id and kind = 'adjustment' and user_id = p_user and paisa = -p_paisa) then
    return;
  end if;
  perform support_private.cash_post(p_user, 'adjustment', -p_paisa, p_id, reason || ' · ' || actor::text);
  perform admin_core.write_audit(actor, 'wallet.debit', 'account', p_user::text, reason,
    null, jsonb_build_object('paisa', -p_paisa, 'request_id', p_id), 'rpc');
end;
$$;
revoke all on function public.admin_wallet_debit(uuid, uuid, bigint, text) from public, anon;
grant execute on function public.admin_wallet_debit(uuid, uuid, bigint, text) to authenticated;
-- Rollback: drop function public.admin_wallet_debit(uuid, uuid, bigint, text);
