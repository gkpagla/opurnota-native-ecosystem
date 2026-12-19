-- Reporting only. Keep scheduling, entitlement, call billing and wallet functions unchanged.
CREATE OR REPLACE FUNCTION public.admin_guest_free_mode(p_offer uuid, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare selected uuid; result jsonb;
begin
  perform admin_core.require('finance.read');
  select id into selected from support_private.guest_free_offers order by created_at desc,id desc limit 1;
  selected := coalesce(p_offer,selected);
  with activity as (
    select d.id,d.media,d.caller_id,d.closed_at,d.media_at,d.free_offer_seconds,
      g.nickname as guest_name,l.nickname as listener_name,coalesce(e.paisa,0) as earning
    from public.cash_dispatches d left join public.profiles g on g.id=d.caller_id
    left join public.profiles l on l.id=d.listener_id
    left join lateral (select sum(paisa) as paisa from public.cash_ledger
      where source=d.id and kind='earning' and user_id=d.listener_id) e on true
    where d.free_offer_id=selected and d.state='closed'
  ), running as (
    select d.id,d.media,d.media_at,g.nickname as guest_name,l.nickname as listener_name,
      greatest(0,floor(extract(epoch from (now()-d.media_at))))::bigint as elapsed_seconds,
      d.caller_id
    from public.cash_dispatches d
    left join public.profiles g on g.id=d.caller_id
    left join public.profiles l on l.id=d.listener_id
    where d.free_offer_id=selected and d.state='connected' and d.closed_at is null and d.media_at is not null
  ), page as (
    select * from activity order by closed_at desc,id limit 26 offset greatest(p_offset,0)
  )
  select jsonb_build_object(
    'selected',selected,
    'active',(select to_jsonb(o)-'actor_id' from support_private.guest_free_offers o
      where o.stopped_at is null and o.starts_at<=now() and o.ends_at>now() order by o.starts_at desc limit 1),
    'scheduled',(select to_jsonb(o)-'actor_id' from support_private.guest_free_offers o
      where o.stopped_at is null and o.starts_at>now() order by o.starts_at limit 1),
    'offers',coalesce((select jsonb_agg(to_jsonb(o)-'actor_id' order by created_at desc,id desc) from support_private.guest_free_offers o),'[]'::jsonb),
    'rows',coalesce((select jsonb_agg(to_jsonb(page) order by closed_at desc,id) from page),'[]'::jsonb),
    'running',coalesce((select jsonb_agg(to_jsonb(r)-'caller_id' order by media_at,id) from running r),'[]'::jsonb),
    'running_count',(select count(*) from running),
    'guests',(select count(*) from (select caller_id from activity where media_at is not null union select caller_id from running) all_guests),
    'connected',(select count(*) from activity where media_at is not null),
    'seconds',(select coalesce(sum(free_offer_seconds),0) from activity),
    'cost',(select coalesce(sum(earning),0) from activity)
  ) into result;
  return result;
end;
$function$

