create function public.guest_active_free_offer() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('mode',o.mode,'ends_at',o.ends_at,'server_now',now())
  from support_private.guest_free_offers o
  where exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='a')
    and o.stopped_at is null and o.starts_at<=now() and o.ends_at>now()
  order by o.starts_at desc limit 1;
$$;

-- A call presented as free must not become a paid call if the offer ends during setup.
create function public.guest_start_free_offer_call(p_media text,p_expected_paisa integer,p_listener uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare dispatch uuid;
begin
  if p_listener is null then
    dispatch := public.cash_start_call(p_media,p_expected_paisa);
  else
    dispatch := public.native_start_direct_call(p_media,p_expected_paisa,p_listener);
  end if;
  if not exists(select 1 from public.cash_dispatches where id=dispatch and caller_id=auth.uid() and free_offer_id is not null) then
    raise exception 'Free offer ended';
  end if;
  return dispatch;
end;
$$;
revoke all on function public.guest_active_free_offer(),public.guest_start_free_offer_call(text,integer,uuid) from public, anon;
grant execute on function public.guest_active_free_offer(),public.guest_start_free_offer_call(text,integer,uuid) to authenticated;
