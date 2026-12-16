-- Keep one Agora configuration for both sides of a booked session.
create table support_private.booking_media_provider (
  booking_id uuid primary key references booking.bookings(id) on delete cascade,
  agora_config_id bigint not null references support_private.agora_configs(id)
);
alter table support_private.booking_media_provider enable row level security;
revoke all on support_private.booking_media_provider from public, anon, authenticated;

create or replace function public.call_agora_context(p_call uuid)
returns table(app_id text, encrypted_certificate text, participant integer)
language plpgsql security definer set search_path to '' as $$
declare
  dispatch public.cash_dispatches%rowtype;
  booked booking.bookings%rowtype;
  actor uuid := auth.uid();
  t timestamptz := clock_timestamp();
begin
  if actor is null or support_private.is_blocked(actor) then
    raise exception 'Call access required' using errcode = '42501';
  end if;

  select * into dispatch from public.cash_dispatches
    where call_id = p_call and state = 'connected' for update;
  if found then
    if actor <> dispatch.caller_id and actor is distinct from dispatch.listener_id then
      raise exception 'Call access required' using errcode = '42501';
    end if;
    insert into support_private.call_media_provider(call_id, agora_config_id)
      values (p_call, (select id from support_private.agora_configs order by id desc limit 1))
      on conflict (call_id) do nothing;
    return query select c.app_id, c.encrypted_certificate,
      case when actor = dispatch.caller_id then 1 else 2 end
      from support_private.call_media_provider p
      left join support_private.agora_configs c on c.id = p.agora_config_id where p.call_id = p_call;
    return;
  end if;

  select * into booked from booking.bookings where id = p_call for update;
  if not found or (actor <> booked.guest_id and actor <> booked.listener_id)
      or booked.status not in ('confirmed', 'active')
      or t < booked.starts_at or t >= booked.ends_at
      or (actor = booked.listener_id and booked.listener_joined_at is null
          and t >= booked.starts_at + interval '5 minutes') then
    raise exception 'Call access required' using errcode = '42501';
  end if;

  insert into support_private.booking_media_provider(booking_id, agora_config_id)
    select p_call, c.id from support_private.agora_configs c order by c.id desc limit 1
    on conflict (booking_id) do nothing;
  return query select c.app_id, c.encrypted_certificate,
    case when actor = booked.guest_id then 1 else 2 end
    from support_private.booking_media_provider p
    join support_private.agora_configs c on c.id = p.agora_config_id where p.booking_id = p_call;
end;
$$;

-- Attendance is separate from media heartbeat, so waiting alone does not accrue time.
create function public.native_booking_attend(p_booking uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare
  side text := booking_private.party(p_booking);
  t timestamptz := booking_private.now();
  b booking.bookings%rowtype;
begin
  select * into b from booking.bookings where id = p_booking for update;
  if b.status not in ('confirmed', 'active') or t < b.starts_at or t >= b.ends_at
      or (side = 'listener' and b.listener_joined_at is null and t >= b.starts_at + interval '5 minutes') then
    raise exception 'Session not open' using errcode = '22023';
  end if;
  if side = 'guest' and b.guest_joined_at is null then
    update booking.bookings set guest_joined_at = t, status = 'active' where id = p_booking;
    perform booking_private.log(auth.uid(), 'booking.join.guest', p_booking);
  elsif side = 'listener' and b.listener_joined_at is null then
    update booking.bookings set listener_joined_at = t, status = 'active' where id = p_booking;
    perform booking_private.log(auth.uid(), 'booking.join.listener', p_booking);
  end if;
end;
$$;
revoke all on function public.native_booking_attend(uuid) from public, anon;
grant execute on function public.native_booking_attend(uuid) to authenticated;
