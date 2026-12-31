-- 107 Admin: today's added payments, one row each (who, method, amount, ID, sender number, time, automatic or approved by an admin). Run after 106.
create or replace function public.admin_pay_auto_today() returns jsonb
language plpgsql security definer set search_path='' as $$
declare day0 timestamptz:=date_trunc('day',now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka'; show_phone boolean:=true;
begin
  perform admin_core.require('payouts.read');
  begin perform admin_core.require('users.read'); exception when others then show_phone:=false; end;
  return coalesce((select jsonb_agg(x order by (x->>'at') desc) from (
    select jsonb_build_object('request_id',r.id,'method',s.method,'paisa',s.paisa,'trx',s.trx_id,'sender',s.sender_no,
      'name',coalesce(p.nickname,''),'phone',case when show_phone then p.phone end,'at',r.reviewed_at,
      'how',case when r.reviewed_by is null then 'auto' else 'admin' end) x
    from pay_auto.sms s join public.cash_requests r on r.id=s.request_id left join public.profiles p on p.id=r.user_id
    where s.status='credited' and s.received_at>=day0
    union all
    select jsonb_build_object('request_id',r.id,'method',n.method,'paisa',n.paisa,'trx',r.trx_id,'sender',n.from_number,
      'name',coalesce(p.nickname,''),'phone',case when show_phone then p.phone end,'at',r.reviewed_at,'how','notif')
    from pay_auto.notifs n join public.cash_requests r on r.id=n.request_id left join public.profiles p on p.id=r.user_id
    where n.status='credited' and n.received_at>=day0) z),'[]'::jsonb);
end $$;
revoke all on function public.admin_pay_auto_today() from public,anon;
grant execute on function public.admin_pay_auto_today() to authenticated;
