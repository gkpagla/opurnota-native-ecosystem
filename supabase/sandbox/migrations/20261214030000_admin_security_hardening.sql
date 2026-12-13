-- Admin security hardening (security review PR 21: HIGH-1, HIGH-2, MEDIUM-1, LOW-1).
-- Follows 20261214020000_admin_operations.sql. SANDBOX ONLY until GK approves.
-- Additive: new wrapper RPCs; replaces only sandbox functions admin_permissions() and admin_record_audit().
-- The live RPCs admin_adjust_cash and admin_review_cash are called unchanged; their grants are NOT changed here.
--
-- NOT done here (needs GK's separate OK, it is a production grant change):
--   revoke execute on public.admin_adjust_cash / public.admin_review_cash from authenticated,
--   so only these wrappers (permission + reason + audit in one transaction) can move money.
--   Until then the live admin (admin.opurnota.app) keeps calling them directly, as today.

-- HIGH-1: wallet credit = permission check + live credit + audit, one transaction.
create function public.admin_wallet_credit(p_id uuid, p_user uuid, p_paisa bigint, p_reason text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('wallet.adjust');
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 200 then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  -- Same lock the live RPC takes, so a concurrent retry with the same id waits here.
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  -- Same request id retried after success: the live RPC is a no-op, so no second audit entry.
  if exists (select 1 from public.cash_ledger
             where source = p_id and kind = 'adjustment' and user_id = p_user and paisa = p_paisa) then
    return;
  end if;
  perform public.admin_adjust_cash(p_id, p_user, p_paisa, btrim(p_reason));
  perform admin_core.write_audit(actor, 'wallet.credit', 'account', p_user::text, p_reason,
    null, jsonb_build_object('paisa', p_paisa, 'request_id', p_id), 'rpc');
end;
$$;

-- HIGH-2: deposit/withdrawal review = permission check + live review + audit, one transaction.
create function public.admin_review_cash_checked(
  p_id uuid, p_action text, p_method text, p_ref text, p_reason text
) returns void
language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := admin_core.require('payouts.manage');
  before_row public.cash_requests%rowtype;
  after_row public.cash_requests%rowtype;
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023';
  end if;
  -- Row lock: a second reviewer waits, then sees the request is no longer pending (no double audit).
  select * into before_row from public.cash_requests where id = p_id for update;
  if not found then
    raise exception 'Request not found' using errcode = '22023';
  end if;
  -- The live RPC silently ignores a non-pending request; raise instead so no false audit entry is written.
  if before_row.status <> 'pending' then
    raise exception 'Request already processed' using errcode = '22023';
  end if;
  perform public.admin_review_cash(p_id, p_action, p_method, p_ref);
  select * into after_row from public.cash_requests where id = p_id;
  if after_row.status = 'pending' then
    raise exception 'Request not changed' using errcode = '22023';
  end if;
  perform admin_core.write_audit(actor,
    'cash.' || before_row.kind || case when after_row.status = 'rejected' then '_reject'
                                       when before_row.kind = 'deposit' then '_approve' else '_paid' end,
    before_row.kind, p_id::text, p_reason,
    jsonb_build_object('status', before_row.status, 'paisa', before_row.paisa, 'user_id', before_row.user_id),
    jsonb_build_object('status', after_row.status, 'method', after_row.method, 'ref', after_row.ref), 'rpc');
end;
$$;

-- MEDIUM-1: an admin with no staff row gets full access only while no Owner has been assigned
-- (bootstrap, same as the live admin today). Once any Owner row exists, admins without a row are Viewers.
create or replace function public.admin_permissions() returns text[]
language sql stable security definer set search_path to '' as $$
  select case
    when public.is_admin() is distinct from true then array[]::text[]
    when not exists (select 1 from admin_core.staff_roles where user_id = auth.uid())
      then case
        when exists (select 1 from admin_core.staff_roles where 'owner' = any(roles))
          then admin_core.role_permissions('viewer')
        else admin_core.role_permissions('owner')
      end
    else coalesce((
      select array_agg(distinct permission order by permission)
      from admin_core.staff_roles s,
           unnest(s.roles) as r(role),
           unnest(admin_core.role_permissions(r.role)) as p(permission)
      where s.user_id = auth.uid()
    ), array[]::text[])
  end;
$$;

-- LOW-1: client audit entries need the permission of the action they describe.
-- cash.* and wallet.credit are removed: the wrappers above write those entries themselves.
create or replace function public.admin_record_audit(
  p_action text, p_target_type text, p_target_id text, p_reason text, p_before jsonb, p_after jsonb
) returns void
language plpgsql security definer set search_path to '' as $$
declare
  needed text := case
    when p_action in ('account.suspend', 'account.unsuspend', 'account.verify', 'account.unverify') then 'users.manage'
    when p_action in ('rate.customer_set', 'rate.listener_set') then 'rates.manage'
    when p_action = 'notice.publish' then 'notices.manage'
  end;
begin
  if public.is_admin() is distinct from true then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if needed is null then
    raise exception 'Unknown audit action' using errcode = '22023';
  end if;
  perform admin_core.require(needed);
  perform admin_core.write_audit(auth.uid(), p_action, p_target_type, p_target_id, p_reason, p_before, p_after, 'client');
end;
$$;

revoke all on function public.admin_wallet_credit(uuid, uuid, bigint, text) from public, anon;
revoke all on function public.admin_review_cash_checked(uuid, text, text, text, text) from public, anon;
grant execute on function public.admin_wallet_credit(uuid, uuid, bigint, text) to authenticated;
grant execute on function public.admin_review_cash_checked(uuid, text, text, text, text) to authenticated;
