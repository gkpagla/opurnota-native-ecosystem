-- 100: Tell the other person when someone blocks them (GK 2026-12-31), with an optional reason.
-- The notice is a system message in the blocked person's support chat ("সাপোর্ট"), written by a trigger on
-- safety.user_blocks and chat.message_blocks, so older apps send it too (without a reason).
-- It can never stop a block (all errors inside are swallowed). Same hiding as session summaries:
-- source_key starts with 'call_summary:' -> no admin push, no admin unread, not in admin inbox preview.
-- The blocked person gets the same user-side push as for a session summary.
-- Hand-written text is stored only here (admin only) and is never copied into any message.
-- Rollback: 100_block_notice_rollback.sql

create table if not exists safety.block_reasons (
  id         bigint generated always as identity primary key,
  blocker_id uuid not null,
  blocked_id uuid not null,
  code       text not null check (code in ('none', 'rude', 'obscene', 'annoying', 'other')),
  note       text check (note is null or char_length(note) <= 300),
  created_at timestamptz not null default now(),
  notified   boolean not null default false
);
create index if not exists block_reasons_pair on safety.block_reasons (blocker_id, blocked_id, created_at desc);

create table if not exists safety.block_notices (
  id           bigint generated always as identity primary key,
  blocker_id   uuid not null,
  blocked_id   uuid not null,
  msg_id       uuid,
  prev_state   text not null,
  reason_label text,
  sent_at      timestamptz not null default now()
);
create index if not exists block_notices_pair on safety.block_notices (blocker_id, blocked_id, id desc);

alter table safety.block_reasons enable row level security;
alter table safety.block_notices enable row level security;
revoke all on safety.block_reasons, safety.block_notices from public, anon, authenticated;

-- 'audio,video,chat' as three t/f letters, e.g. 'ttf'.
create or replace function safety.block_state(p_blocker uuid, p_blocked uuid) returns text
language sql stable security definer set search_path to '' as $$
  select coalesce((select case when b.audio then 't' else 'f' end || case when b.video then 't' else 'f' end
                   from safety.user_blocks b where b.blocker_id = p_blocker and b.blocked_id = p_blocked), 'ff')
      || case when exists (select 1 from chat.message_blocks m where m.blocker_id = p_blocker and m.blocked_id = p_blocked) then 't' else 'f' end;
$$;
revoke all on function safety.block_state(uuid, uuid) from public, anon, authenticated;

create or replace function safety.block_what(p_a boolean, p_v boolean, p_c boolean) returns text
language sql immutable set search_path to '' as $$
  select nullif(concat_ws(' এবং ',
    case when p_a and p_v then 'অডিও ও ভিডিও সেশন' when p_a then 'অডিও সেশন' when p_v then 'ভিডিও সেশন' end,
    case when p_c then 'চ্যাট' end), '');
$$;

-- Writes or merges the notice. Never raises.
create or replace function safety.send_block_notice(p_blocker uuid, p_blocked uuid, p_prev text, p_cur text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  last_n safety.block_notices%rowtype;
  base text := p_prev;
  nick text;
  on_t text; off_t text; label text; txt text; key text; mid uuid;
  r safety.block_reasons%rowtype;
begin
  begin
    select * into last_n from safety.block_notices
      where blocker_id = p_blocker and blocked_id = p_blocked order by id desc limit 1;
    if found and last_n.sent_at > now() - interval '2 minutes'
       and exists (select 1 from public.support_messages where id = last_n.msg_id) then
      base := last_n.prev_state;                       -- quick repeat: merge into the same message
      if p_cur = base then                             -- back to where it started: take the notice back
        delete from public.support_messages where id = last_n.msg_id;
        delete from safety.block_notices where id = last_n.id;
        return;
      end if;
    else
      last_n := null;
      if (select count(*) from safety.block_notices where blocker_id = p_blocker and blocked_id = p_blocked
            and sent_at > now() - interval '24 hours') >= 6 then
        return;                                        -- daily cap per pair
      end if;
    end if;

    select nickname into nick from public.profiles where id = p_blocker;
    on_t := safety.block_what(substr(p_cur,1,1)='t' and substr(base,1,1)='f', substr(p_cur,2,1)='t' and substr(base,2,1)='f',
                              substr(p_cur,3,1)='t' and substr(base,3,1)='f');
    off_t := safety.block_what(substr(base,1,1)='t' and substr(p_cur,1,1)='f', substr(base,2,1)='t' and substr(p_cur,2,1)='f',
                               substr(base,3,1)='t' and substr(p_cur,3,1)='f');
    if on_t is null and off_t is null then return; end if;

    label := last_n.reason_label;
    select * into r from safety.block_reasons
      where blocker_id = p_blocker and blocked_id = p_blocked and not notified and created_at > now() - interval '1 minute'
      order by id desc limit 1;
    if found then
      update safety.block_reasons set notified = true where id = r.id;
      label := case r.code when 'rude' then 'ভালোভাবে কথা বলেননি' when 'obscene' then 'অশালীন কথা বা অনুরোধ'
                           when 'annoying' then 'বারবার বিরক্ত করা' when 'other' then 'অন্য কারণ' else null end;
    end if;
    if on_t is null then label := null; end if;

    txt := concat_ws(E'\n',
      case when on_t is not null then coalesce(nick, 'একজন ব্যবহারকারী') || ' আপনার সাথে ' || on_t || ' বন্ধ করেছেন।' end,
      case when on_t is not null and label is not null then 'কারণ: ' || label end,
      case when off_t is not null then coalesce(nick, 'একজন ব্যবহারকারী') || ' আপনার সাথে ' || off_t || ' আবার চালু করেছেন।' end);

    if last_n.id is not null then
      update public.support_messages set body = txt where id = last_n.msg_id;
      update safety.block_notices set reason_label = label where id = last_n.id;
    else
      key := 'call_summary:block:' || p_blocker::text || ':' || p_blocked::text || ':' || gen_random_uuid()::text;
      perform support_private.call_summary_send(p_blocked, key, txt);
      select id into mid from public.support_messages where source_key = key;
      if mid is not null then
        insert into safety.block_notices(blocker_id, blocked_id, msg_id, prev_state, reason_label) values (p_blocker, p_blocked, mid, p_prev, label);
      end if;
    end if;
  exception when others then
    null;                                              -- a notice problem must never undo a block
  end;
end;
$$;
revoke all on function safety.send_block_notice(uuid, uuid, text, text) from public, anon, authenticated;

create or replace function safety.tg_block_notice() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  blocker uuid := coalesce(new.blocker_id, old.blocker_id);
  blocked uuid := coalesce(new.blocked_id, old.blocked_id);
  cur text; prev text;
begin
  begin
    -- Only when the person themself changes it (admin removal, SQL editor, deleted accounts: no notice).
    if auth.uid() is distinct from blocker then return null; end if;
    cur := safety.block_state(blocker, blocked);
    if tg_table_name = 'user_blocks' then
      prev := case when tg_op = 'INSERT' then 'ff' else case when old.audio then 't' else 'f' end || case when old.video then 't' else 'f' end end || substr(cur, 3, 1);
    else
      prev := substr(cur, 1, 2) || case when tg_op = 'INSERT' then 'f' else 't' end;
    end if;
    if prev <> cur then perform safety.send_block_notice(blocker, blocked, prev, cur); end if;
  exception when others then
    null;
  end;
  return null;
end;
$$;
revoke all on function safety.tg_block_notice() from public, anon, authenticated;

drop trigger if exists block_notice on safety.user_blocks;
create trigger block_notice after insert or update or delete on safety.user_blocks
  for each row execute function safety.tg_block_notice();
drop trigger if exists block_notice on chat.message_blocks;
create trigger block_notice after insert or update or delete on chat.message_blocks
  for each row execute function safety.tg_block_notice();

-- New app call: block (audio / video / chat) with an optional reason. p_code: none|rude|obscene|annoying|other.
-- Only the code picks the words the other person reads. p_note stays here for admin.
create or replace function public.safety_block_with_reason(p_user uuid, p_audio boolean, p_video boolean, p_chat boolean,
  p_code text default null, p_note text default null) returns void
language plpgsql security definer set search_path to '' as $$
declare
  me public.profiles%rowtype := safety.require_member();
  c text := coalesce(nullif(btrim(p_code), ''), 'none');
  n text := left(nullif(btrim(p_note), ''), 300);
begin
  if p_user is null or p_user = me.id
     or not exists (select 1 from public.profiles where id = p_user and role in ('a', 'b')) then
    raise exception 'User not found' using errcode = '22023';
  end if;
  if c not in ('none', 'rude', 'obscene', 'annoying', 'other') then
    raise exception 'Unknown reason' using errcode = '22023';
  end if;
  if not (coalesce(p_audio, false) or coalesce(p_video, false) or coalesce(p_chat, false)) then
    raise exception 'Nothing to block' using errcode = '22023';
  end if;
  if c <> 'none' or n is not null then
    insert into safety.block_reasons(blocker_id, blocked_id, code, note) values (me.id, p_user, c, n);
  end if;
  if coalesce(p_audio, false) or coalesce(p_video, false) then
    perform public.safety_set_call_block(p_user, coalesce(p_audio, false), coalesce(p_video, false));
  end if;
  if coalesce(p_chat, false) then
    perform public.chat_set_message_block(p_user, true);
  end if;
end;
$$;
revoke all on function public.safety_block_with_reason(uuid, boolean, boolean, boolean, text, text) from public, anon;
grant execute on function public.safety_block_with_reason(uuid, boolean, boolean, boolean, text, text) to authenticated;

-- Admin: same list as before, plus the reason of the CURRENT block (a reason older than this block does not count).
create or replace function public.admin_user_blocks_checked(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  perform admin_core.require('users.manage');
  return coalesce((
    select jsonb_agg(x order by x->>'created_at' desc) from (
      select jsonb_build_object('kind','call','blocker_id',b.blocker_id,'blocked_id',b.blocked_id,
        'blocker_name',coalesce(pa.nickname,''),'blocked_name',coalesce(pb.nickname,''),
        'audio',b.audio,'video',b.video,'created_at',b.created_at,
        'reason_code',rr.code,'reason_note',rr.note) x
      from safety.user_blocks b join public.profiles pa on pa.id=b.blocker_id join public.profiles pb on pb.id=b.blocked_id
      left join lateral (select r.code, r.note from safety.block_reasons r where r.blocker_id=b.blocker_id and r.blocked_id=b.blocked_id and r.created_at >= b.created_at - interval '1 minute'
                         order by r.id desc limit 1) rr on true
      where p_user in (b.blocker_id,b.blocked_id) and (b.audio or b.video)
      union all
      select jsonb_build_object('kind','chat','blocker_id',m.blocker_id,'blocked_id',m.blocked_id,
        'blocker_name',coalesce(pa.nickname,''),'blocked_name',coalesce(pb.nickname,''),
        'audio',false,'video',false,'created_at',m.created_at,
        'reason_code',rr.code,'reason_note',rr.note)
      from chat.message_blocks m join public.profiles pa on pa.id=m.blocker_id join public.profiles pb on pb.id=m.blocked_id
      left join lateral (select r.code, r.note from safety.block_reasons r where r.blocker_id=m.blocker_id and r.blocked_id=m.blocked_id and r.created_at >= m.created_at - interval '1 minute'
                         order by r.id desc limit 1) rr on true
      where p_user in (m.blocker_id,m.blocked_id)
    ) t), '[]'::jsonb);
end $$;
