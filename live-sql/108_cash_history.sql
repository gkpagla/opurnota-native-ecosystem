-- 108 Admin: approved / cancelled deposit history (newest decision first), with who decided and automatic or by hand. Run after 107.
create or replace function public.admin_cash_history(p_status text,p_offset int default 0) returns jsonb
language plpgsql security definer set search_path='' as $$
declare show_phone boolean:=true;
begin
  perform admin_core.require('payouts.read');
  if p_status not in('approved','rejected') then raise exception 'bad status'; end if;
  begin perform admin_core.require('users.read'); exception when others then show_phone:=false; end;
  return jsonb_build_object(
   'total',(select count(*) from public.cash_requests r where r.kind='deposit' and r.status=p_status),
   'rows',coalesce((select jsonb_agg(x) from (
    select jsonb_build_object('id',r.id,'name',coalesce(p.nickname,''),'phone',case when show_phone then p.phone end,
       'paisa',r.paisa,'method',coalesce(r.trx_method,r.method),'trx',coalesce(r.trx_id,r.ref),'sender',r.from_number,
       'requested',r.created_at,'decided',r.reviewed_at,'by',case when r.reviewed_by is null then null else coalesce(a.nickname,'অ্যাডমিন') end,
       'how',case when r.auto_state in('credited_notif') then 'notif' when r.auto_state='credited' and r.reviewed_by is null then 'auto' else 'hand' end) x
    from public.cash_requests r left join public.profiles p on p.id=r.user_id left join public.profiles a on a.id=r.reviewed_by
    where r.kind='deposit' and r.status=p_status
    order by coalesce(r.reviewed_at,r.created_at) desc,r.id limit 25 offset greatest(coalesce(p_offset,0),0)) z),'[]'::jsonb));
end $$;
revoke all on function public.admin_cash_history(text,int) from public,anon;
grant execute on function public.admin_cash_history(text,int) to authenticated;
