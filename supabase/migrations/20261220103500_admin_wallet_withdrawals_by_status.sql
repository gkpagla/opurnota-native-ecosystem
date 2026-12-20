create function public.admin_wallet_withdrawals_by_status(p_status text,p_offset integer)
returns table (
  id uuid,user_id uuid,nickname text,paisa bigint,status text,method text,
  account text,ref text,due_on date,created_at timestamptz,total bigint
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('payouts.read');
  return query
    select r.id,r.user_id,p.nickname::text,r.paisa::bigint,r.status,r.method,
      case when 'payouts.manage'=any(public.admin_permissions()) then r.account
        when r.account is not null then payout_private.mask(r.account) end,
      r.ref,r.due_on,r.created_at,count(*) over ()
    from public.cash_requests r join public.profiles p on p.id=r.user_id
    where r.kind='withdrawal' and r.status=p_status
    order by r.due_on,r.created_at,r.id
    limit 25 offset greatest(coalesce(p_offset,0),0);
end;
$$;

revoke all on function public.admin_wallet_withdrawals_by_status(text,integer) from public, anon;
grant execute on function public.admin_wallet_withdrawals_by_status(text,integer) to authenticated;
