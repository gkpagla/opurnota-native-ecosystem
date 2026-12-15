-- Separate audio and video call blocks (GK 2026-12-15). SANDBOX / STAGING ONLY.
--
-- Three independent per-person switches: chat block (chat.message_blocks), audio call block, video call block.
-- The existing safety.user_blocks row now carries two flags (audio, video), both TRUE for every block made so far,
-- so nothing already blocked is released. An audio block stops audio only: the instant-call ring for audio,
-- audio booking. Video keeps working, and the other way round.
-- Either person blocking counts for both (same as before). Report and rating are not part of this.
--
-- Like 20261215000100 this REPLACES (by exact text patch, stops if the text is not found exactly once)
-- cash_start_call and cash_incoming and two booking functions, so production needs GK's separate approval.
-- Requires 20261215000000 (safety), 20261215000100 (ring), 20261216010000 (booking).

alter table safety.user_blocks
  add column audio boolean not null default true,
  add column video boolean not null default true,
  add constraint user_blocks_some_media check (audio or video);

-- Blocked for this media either way (a blocked b, or b blocked a)? Unknown media = any block.
create function safety.is_blocked_pair_media(p_a uuid, p_b uuid, p_media text) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (
    select 1 from safety.user_blocks
    where ((blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a))
      and case p_media when 'audio' then audio when 'video' then video else true end
  );
$$;

-- Both media blocked (a full call block either way).
create function safety.is_blocked_pair_full(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (
    select 1 from safety.user_blocks
    where ((blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a)) and audio and video
  );
$$;

-- Set my call blocks for one person. (true,true) = both, (false,false) = unblock.
create function public.safety_set_call_block(p_user uuid, p_audio boolean, p_video boolean) returns void
language plpgsql security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := safety.require_member();
begin
  if p_user is null or p_user = me.id
     or not exists (select 1 from public.profiles where id = p_user and role in ('a', 'b')) then
    raise exception 'User not found' using errcode = '22023';
  end if;
  if not coalesce(p_audio, false) and not coalesce(p_video, false) then
    delete from safety.user_blocks where blocker_id = me.id and blocked_id = p_user;
  else
    insert into safety.user_blocks(blocker_id, blocked_id, audio, video)
      values (me.id, p_user, coalesce(p_audio, false), coalesce(p_video, false))
    on conflict (blocker_id, blocked_id) do update set audio = excluded.audio, video = excluded.video;
  end if;
end;
$$;

create function public.safety_my_call_blocks()
returns table(user_id uuid, nickname text, avatar_url text, audio boolean, video boolean, blocked_at timestamptz)
language plpgsql stable security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := safety.require_member();
begin
  return query
    select p.id, p.nickname, p.avatar_url, b.audio, b.video, b.created_at
    from safety.user_blocks b join public.profiles p on p.id = b.blocked_id
    where b.blocker_id = me.id order by b.created_at desc;
end;
$$;

-- Online list: a Listener stays visible while at least one media still works; a blocked media is switched off.
create or replace function public.safety_online_listeners_by_media()
returns table(id uuid, nickname text, avatar_url text, is_busy boolean, accepts_audio boolean, accepts_video boolean)
language sql stable security definer set search_path to '' as $$
  select l.id, l.nickname, l.avatar_url, l.is_busy,
         l.accepts_audio and not safety.is_blocked_pair_media(auth.uid(), l.id, 'audio'),
         l.accepts_video and not safety.is_blocked_pair_media(auth.uid(), l.id, 'video')
  from public.online_listeners_by_media() l
  where not safety.is_blocked_pair_full(auth.uid(), l.id);
$$;

-- Exact text patches ------------------------------------------------------------------------------
create function pg_temp.patch(p_fn text, p_old text, p_new text) returns void
language plpgsql as $$
declare
  def text := pg_get_functiondef(p_fn::regprocedure);
begin
  if position(p_new in def) > 0 then return; end if;   -- already applied
  if (char_length(def) - char_length(replace(def, p_old, ''))) / char_length(p_old) <> 1 then
    raise exception 'Unexpected definition of %, not patched', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end;
$$;

-- Instant call: the ring checks the media of this call only.
select pg_temp.patch('public.cash_start_call(text,integer)',
  'safety.is_blocked_pair(actor, p.id)', 'safety.is_blocked_pair_media(actor, p.id, p_media)');
select pg_temp.patch('public.cash_incoming()',
  'safety.is_blocked_pair(actor, o.caller_id)', 'safety.is_blocked_pair_media(actor, o.caller_id, o.media)');

-- Booking: a slot stays listed unless both media are blocked, or the slot is audio-only and audio is blocked;
-- booking a media that is blocked is refused like a missing slot.
create or replace function booking_private.blocked_pair(p_a uuid, p_b uuid) returns boolean
language plpgsql stable security definer set search_path to '' as $$
begin
  if to_regprocedure('safety.is_blocked_pair_full(uuid,uuid)') is null then return false; end if;
  return safety.is_blocked_pair_full(p_a, p_b);
end;
$$;
create function booking_private.blocked_media(p_a uuid, p_b uuid, p_media text) returns boolean
language plpgsql stable security definer set search_path to '' as $$
begin
  if to_regprocedure('safety.is_blocked_pair_media(uuid,uuid,text)') is null then return false; end if;
  return safety.is_blocked_pair_media(p_a, p_b, p_media);
end;
$$;
revoke all on function booking_private.blocked_media(uuid, uuid, text) from public, anon, authenticated;
revoke all on function safety.is_blocked_pair_media(uuid, uuid, text), safety.is_blocked_pair_full(uuid, uuid) from public, anon, authenticated;

select pg_temp.patch('public.booking_slots(uuid)',
  'and not booking_private.blocked_pair(uid, s.listener_id))',
  'and not booking_private.blocked_pair(uid, s.listener_id) and not (s.mode = ''audio'' and booking_private.blocked_media(uid, s.listener_id, ''audio'')))');

select pg_temp.patch('public.booking_book(uuid,timestamptz,integer,text)',
  'booking_private.blocked_pair(uid, s.listener_id) then',
  'booking_private.blocked_pair(uid, s.listener_id) or booking_private.blocked_media(uid, s.listener_id, p_media) then');

do $$
declare
  fn text;
begin
  foreach fn in array array['public.safety_set_call_block(uuid, boolean, boolean)', 'public.safety_my_call_blocks()'] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;

-- People I blocked for chat (for the one block list in the apps). Needs the paid chat migration; flag-gated like chat.
do $mig$
begin
  if to_regclass('chat.message_blocks') is null then return; end if;
  execute $f$
    create function public.chat_my_blocks()
    returns table(user_id uuid, nickname text, avatar_url text, blocked_at timestamptz)
    language plpgsql stable security definer set search_path to '' as $b$
    declare
      me public.profiles%rowtype := chat_private.member();
    begin
      return query
        select p.id, p.nickname, p.avatar_url, b.created_at
        from chat.message_blocks b join public.profiles p on p.id = b.blocked_id
        where b.blocker_id = me.id order by b.created_at desc;
    end;
    $b$
  $f$;
  revoke all on function public.chat_my_blocks() from public, anon;
  grant execute on function public.chat_my_blocks() to authenticated;
end;
$mig$;
