create function public.admin_session_history(p_from timestamptz, p_to timestamptz, p_search text, p_media text, p_source text, p_status text, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform admin_core.require('users.read');
  with sessions as (
    select d.id, 'call'::text as source, d.media::text, d.caller_id as guest_id, d.listener_id,
      coalesce(d.media_at,d.accepted_at) as started_at, d.closed_at as ended_at,
      case when d.media_at is null then 'not_connected' else 'completed' end as status,
      case when d.media_at is null then 0 else greatest(0,floor(extract(epoch from d.closed_at-d.media_at))) end as connected_seconds,
      d.paid_seconds as billed_seconds, null::text as end_cause
    from public.cash_dispatches d where d.state='closed' and d.closed_at >= p_from and d.closed_at < p_to
    union all
    select b.id, 'booking', b.media::text, b.guest_id, b.listener_id, b.starts_at,
      coalesce(b.ended_at,s.settled_at), b.status::text, coalesce(s.connected_seconds,b.connected_ms/1000),
      s.chargeable_seconds, b.end_cause::text
    from booking.bookings b left join booking.settlements s on s.booking_id=b.id
    where b.status in ('completed','listener_no_show','both_no_show','cancelled')
      and coalesce(b.ended_at,s.settled_at) >= p_from and coalesce(b.ended_at,s.settled_at) < p_to
  ), page as (
    select s.*, g.nickname as guest_name, l.nickname as listener_name
    from sessions s left join public.profiles g on g.id=s.guest_id left join public.profiles l on l.id=s.listener_id
    where (p_media='' or s.media=p_media) and (p_source='' or s.source=p_source)
      and (p_status='' or s.status=p_status)
      and (p_search='' or strpos(lower(coalesce(g.nickname,'')),lower(p_search))>0 or strpos(lower(coalesce(l.nickname,'')),lower(p_search))>0)
    order by ended_at desc, source, id limit 26 offset greatest(0,p_offset)
  ), details as (
    select p.*, case when p.source='booking' then b.guest_charge_paisa else coalesce(c.charge,0) end as charge,
      case when p.source='booking' then b.listener_earning_paisa else coalesce(c.earning,0) end as earning,
      case when p.source='booking' then b.guest_refund_paisa end as refund
    from page p left join booking.settlements b on p.source='booking' and b.booking_id=p.id
    left join lateral (
      select sum(abs(paisa)) filter(where kind='charge' and user_id=p.guest_id) as charge,
        sum(abs(paisa)) filter(where kind='earning' and user_id=p.listener_id) as earning
      from public.cash_ledger where p.source='call' and source=p.id
    ) c on true
  )
  select coalesce(jsonb_agg(to_jsonb(details) order by ended_at desc,source,id),'[]'::jsonb) into result from details;
  return result;
end;
$$;
revoke all on function public.admin_session_history(timestamptz,timestamptz,text,text,text,text,integer) from public, anon;
grant execute on function public.admin_session_history(timestamptz,timestamptz,text,text,text,text,integer) to authenticated;
