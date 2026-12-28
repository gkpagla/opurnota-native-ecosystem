-- 66: video-call chat box shows the Listener's gifted SMS too ("ফ্রি বার্তা: ১টি · উপহার বার্তা: ৪০টি"). Display only: one new field giftLeft. No billing change.
-- Needs SQL 58 (chat.gift_balance) already run. Rollback: 66_call_chat_info_gift_rollback.sql
create or replace function public.call_chat_info(p_call text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); s chat.settings := chat_private.settings(); d public.cash_dispatches%rowtype; on_ boolean; r text;
begin
  if me is null or call_chat.peer(p_call, me) is null then return null; end if;
  on_ := split_part(p_call, ':', 1) = 'call' and coalesce((select charge_on from call_chat.settings where id), false);
  if not on_ then return jsonb_build_object('chargeOn', false); end if;
  select * into d from public.cash_dispatches where call_id = split_part(p_call, ':', 2)::uuid;
  r := case when d.caller_id = me then 'a' else 'b' end;
  return jsonb_build_object('chargeOn', true, 'role', r,
    'pricePaisa', case when r = 'a' then s.guest_price_paisa else s.listener_price_paisa end,
    'freeLeft', case when r = 'b' then chat_private.free_left(me) else 0 end,
    'giftLeft', case when r = 'b' then coalesce((select sms from chat.gift_balance where listener_id = me), 0) else 0 end,
    'balancePaisa', chat_private.balance(me));
end $$;
