-- Admin "separate two users": those two can no longer call (instant, booking, audio/video) or chat with each other.
-- Everyone else is unaffected. Admin-only (users.manage); users cannot lift it. Both get a notice. Undo = lift (audited).
-- Ongoing calls are not cut; confirmed future bookings between the pair are cancelled with a full refund.
-- Rollback: 39_admin_separate_users_rollback.sql
create table if not exists safety.admin_separations (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references public.profiles(id) on delete cascade,
  user_b uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 500),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  lifted_at timestamptz,
  lifted_by uuid,
  lift_reason text,
  check (user_a < user_b)
);
create unique index if not exists admin_separations_active on safety.admin_separations (user_a, user_b) where lifted_at is null;
create index if not exists admin_separations_b on safety.admin_separations (user_b) where lifted_at is null;
alter table safety.admin_separations enable row level security;
revoke all on safety.admin_separations from public, anon, authenticated;

create or replace function safety.admin_separated(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from safety.admin_separations
    where lifted_at is null and user_a = least(p_a, p_b) and user_b = greatest(p_a, p_b));
$$;
revoke all on function safety.admin_separated(uuid, uuid) from public, anon, authenticated;

create or replace function safety.is_blocked_pair(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select safety.admin_separated(p_a, p_b) or exists (
    select 1 from safety.user_blocks
    where (blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a));
$$;
create or replace function safety.is_blocked_pair_media(p_a uuid, p_b uuid, p_media text) returns boolean
language sql stable security definer set search_path to '' as $$
  select safety.admin_separated(p_a, p_b) or exists (
    select 1 from safety.user_blocks
    where ((blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a))
      and case p_media when 'audio' then audio when 'video' then video else true end);
$$;
create or replace function safety.is_blocked_pair_full(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select safety.admin_separated(p_a, p_b) or exists (
    select 1 from safety.user_blocks
    where ((blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a)) and audio and video);
$$;
create or replace function chat_private.pair_blocked(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select safety.admin_separated(p_a, p_b) or exists (select 1 from chat.message_blocks
    where (blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a));
$$;

create or replace function public.admin_separate_users_checked(p_user uuid, p_other_phone text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('users.manage');
  why text := nullif(btrim(p_reason), '');
  digits text := regexp_replace(coalesce(p_other_phone, ''), '\D', '', 'g');
  other uuid; a uuid; b uuid; sid uuid; r record; n int := 0;
  notice text := 'আপনার সাথে একটি অভিযোগ/অসঙ্গতির কারণে নিরাপত্তার জন্য এই ব্যবহারকারীর সাথে কল, বুকিং ও মেসেজ এখন থেকে বন্ধ করা হলো। ভুল মনে হলে সাপোর্টে যোগাযোগ করুন।';
begin
  if why is null or char_length(why) > 500 then raise exception 'Reason required' using errcode = '22023'; end if;
  if char_length(digits) < 6 then raise exception 'phone_required' using errcode = '22023'; end if;
  select id into other from public.profiles
   where role in ('a','b') and id <> p_user and regexp_replace(coalesce(phone,''), '\D', '', 'g') = digits limit 1;
  if other is null then raise exception 'user_not_found' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.profiles where id = p_user and role in ('a','b')) then
    raise exception 'user_not_found' using errcode = 'P0002'; end if;
  a := least(p_user, other); b := greatest(p_user, other);
  if exists (select 1 from safety.admin_separations where user_a = a and user_b = b and lifted_at is null) then
    raise exception 'already_separated' using errcode = '22023'; end if;
  insert into safety.admin_separations(user_a, user_b, reason, created_by) values (a, b, why, actor) returning id into sid;
  -- confirmed future bookings between the pair: cancel, full refund
  for r in select * from booking.bookings
           where status = 'confirmed' and ends_at > booking_private.now()
             and ((guest_id = a and listener_id = b) or (guest_id = b and listener_id = a)) for update loop
    perform booking_private.post(r.guest_id, 'refund', r.reserved_paisa, r.id, 'cancel_refund', 'বুকিং বাতিল (অ্যাডমিন): পুরো টাকা ফেরত', r.id);
    update booking.bookings set status = 'cancelled', ended_at = booking_private.now() where id = r.id;
    n := n + 1;
  end loop;
  insert into public.support_messages(user_id, sender_id, kind, body) values (a, null, 'message', notice), (b, null, 'message', notice);
  perform admin_core.write_audit(actor, 'users.separate', 'profile', p_user::text, why,
    jsonb_build_object('separated', false), jsonb_build_object('separated', true, 'other', other, 'cancelledBookings', n), 'rpc');
  return jsonb_build_object('ok', true, 'id', sid, 'cancelled_bookings', n);
end $$;

create or replace function public.admin_separations_checked(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('users.manage');
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'other_name', coalesce(p.nickname, ''), 'other_phone', p.phone,
            'reason', s.reason, 'created_at', s.created_at) order by s.created_at desc)
    from safety.admin_separations s
    join public.profiles p on p.id = case when s.user_a = p_user then s.user_b else s.user_a end
    where s.lifted_at is null and p_user in (s.user_a, s.user_b)), '[]'::jsonb);
end $$;

create or replace function public.admin_lift_separation_checked(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := admin_core.require('users.manage'); why text := nullif(btrim(p_reason), ''); s safety.admin_separations%rowtype;
begin
  if why is null or char_length(why) > 500 then raise exception 'Reason required' using errcode = '22023'; end if;
  select * into s from safety.admin_separations where id = p_id and lifted_at is null for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  update safety.admin_separations set lifted_at = now(), lifted_by = actor, lift_reason = why where id = p_id;
  perform admin_core.write_audit(actor, 'users.separate_lift', 'profile', s.user_a::text, why,
    jsonb_build_object('separated', true, 'other', s.user_b), jsonb_build_object('separated', false), 'rpc');
end $$;

revoke all on function public.admin_separate_users_checked(uuid, text, text), public.admin_separations_checked(uuid),
  public.admin_lift_separation_checked(uuid, text) from public, anon;
grant execute on function public.admin_separate_users_checked(uuid, text, text), public.admin_separations_checked(uuid),
  public.admin_lift_separation_checked(uuid, text) to authenticated;
