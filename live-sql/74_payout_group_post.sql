-- 74: (1) every withdrawal marked "paid" posts one masked summary in the group chat (সবাই মিলে গল্প);
--     (2) admin can read and write in that group (shown as "অ্যাডমিন").
-- Nothing existing is changed except story_feed (admin sender is shown as "অ্যাডমিন"). Safe to run more than once.
-- A failure of the group post can never stop or undo marking a withdrawal paid. One payment = one post.
-- Rollback: 74_payout_group_post_rollback.sql
begin;

create or replace function support_private.bn_digits(p text) returns text
language sql immutable set search_path = '' as $$
  select translate(coalesce(p, ''), '0123456789', '০১২৩৪৫৬৭৮৯')
$$;

-- Admin messages need a profile as sender: the admin's own profile, else the first admin profile.
create or replace function support_private.story_admin_sender(p_actor uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select id from public.profiles where id = p_actor and role = 'admin'),
    (select id from public.profiles where role = 'admin' order by created_at, id limit 1))
$$;

create or replace function support_private.story_payout_text(p_user uuid, p_paisa bigint, p_method text, p_account text, p_ref text, p_at timestamptz)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  nm text := coalesce((select nickname from public.profiles where id = p_user), '');
  w text := (greatest(coalesce(p_paisa, 0), 0) / 100)::text;
  k int; d text; r text := coalesce(p_ref, '');
  amt text; ph text; rf text; d_at timestamptz := coalesce(p_at, now());
begin
  -- amount: first 2 digits (1 if only 2 digits), the rest as stars, same total length
  k := case when length(w) >= 3 then 2 when length(w) = 2 then 1 else 0 end;
  amt := '৳' || support_private.bn_digits(left(w, k)) || repeat('*', length(w) - k);
  -- account: only digits, local format, first 5 digits visible
  d := regexp_replace(coalesce(p_account, ''), '\D', '', 'g');
  if d like '880%' and length(d) >= 12 then d := '0' || substr(d, 4); end if;
  if d = '' then ph := '-';
  else
    k := case when length(d) >= 8 then 5 else greatest(length(d) - 4, 0) end;
    ph := support_private.bn_digits(left(d, k)) || repeat('*', length(d) - k);
  end if;
  -- reference: first 5 characters visible
  if r = '' then rf := '-';
  else
    k := case when length(r) >= 8 then 5 else greatest(length(r) - 3, 0) end;
    rf := left(r, k) || repeat('*', length(r) - k);
  end if;
  return E'✅ উত্তোলনের টাকা পাঠানো হয়েছে\nশ্রোতার নাম: ' || nm
    || E'\nপরিমাণ: ' || amt
    || E'\n' || case p_method when 'bkash' then 'বিকাশ' when 'nagad' then 'নগদ' when 'rocket' then 'রকেট' when 'bank' then 'ব্যাংক' else coalesce(p_method, '') end || ': ' || ph
    || E'\nট্রানজেকশন নম্বর: ' || rf
    || E'\nতারিখ: ' || support_private.bn_digits(extract(day from (d_at at time zone 'Asia/Dhaka'))::int::text) || ' '
    || (array['জানুয়ারি','ফেব্রুয়ারি','মার্চ','এপ্রিল','মে','জুন','জুলাই','আগস্ট','সেপ্টেম্বর','অক্টোবর','নভেম্বর','ডিসেম্বর'])[extract(month from (d_at at time zone 'Asia/Dhaka'))::int];
end $$;

-- Posts the summary. Never raises: a problem here must not touch the payment.
create or replace function support_private.story_payout_post(p_request uuid, p_user uuid, p_paisa bigint, p_method text, p_account text, p_ref text)
returns void language plpgsql security definer set search_path = '' as $$
declare sender uuid; mid uuid := md5('story-payout:' || p_request::text)::uuid;
begin
  begin
    sender := support_private.story_admin_sender(auth.uid());
    if sender is null then return; end if;
    insert into chat.story_messages(id, sender, body)
      values (mid, sender, support_private.story_payout_text(p_user, p_paisa, p_method, p_account, p_ref, now()))
      on conflict (id) do nothing;
    perform realtime.send('{}'::jsonb, 'refresh', 'everyone_story', false);
  exception when others then
    null;
  end;
end $$;

create or replace function support_private.story_payout_trg_cash() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform support_private.story_payout_post(new.id, new.user_id, new.paisa, new.method, new.account, new.ref);
  return null;
end $$;

create or replace function support_private.story_payout_trg_app() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform support_private.story_payout_post(new.id, new.listener_id, new.paisa, new.method, new.account_number, new.ref);
  return null;
end $$;

drop trigger if exists story_payout_post on public.cash_requests;
create trigger story_payout_post after update on public.cash_requests for each row
  when (new.kind = 'withdrawal' and new.status = 'paid' and old.status is distinct from 'paid')
  execute function support_private.story_payout_trg_cash();

drop trigger if exists story_payout_post on payout.requests;
create trigger story_payout_post after update on payout.requests for each row
  when (new.status = 'paid' and old.status is distinct from 'paid')
  execute function support_private.story_payout_trg_app();

-- The app feed: an admin sender is always shown as "অ্যাডমিন" (role admin). Everything else is unchanged.
create or replace function public.story_feed(p_before timestamptz default null, p_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles := chat_private.member();
  quota integer := (select daily_limit from chat.story_settings where enabled and (guest_enabled or me.role<>'a'));
  used_count integer := (select used from chat.story_usage where listener=me.id and day=chat_private.today());
begin
  return jsonb_build_object('ready',quota is not null,'enabled',(select enabled from chat.story_settings),
    'balance',chat_private.balance(me.id),
    'price',case when me.role='a' then 100 else (chat_private.settings()).listener_price_paisa end,
    'left',case when me.role='b' then greatest(0,quota-coalesce(used_count,0)) else 0 end,
    'messages',coalesce((select jsonb_agg(row_data order by sent_at desc,id desc) from (
      select m.id,m.body,m.sent_at,m.sender,
        case when p.role='admin' then 'অ্যাডমিন' else p.nickname end as nickname,
        case when p.role='admin' then null else p.avatar_url end as avatar_url,p.role,
        chat_private.story_counts(m.id,me.id) reactions
      from chat.story_messages m join public.profiles p on p.id=m.sender
      where m.sent_at > now()-interval '7 days'
        and (p_before is null or (m.sent_at,m.id)<(p_before,p_id))
      order by m.sent_at desc,m.id desc limit 40
    ) row_data),'[]'::jsonb));
end;
$$;

-- Admin web: read the group and write in it (no charge, no daily limit, no word filter).
create or replace function public.admin_story_feed(p_before timestamptz default null, p_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_core.require('settings.manage');
  return jsonb_build_object(
    'enabled', (select enabled from chat.story_settings),
    'guest_enabled', (select guest_enabled from chat.story_settings),
    'messages', coalesce((select jsonb_agg(row_data order by sent_at desc, id desc) from (
      select m.id, m.body, m.sent_at, m.sender,
        case when p.role = 'admin' then 'অ্যাডমিন' else p.nickname end as nickname, p.role
      from chat.story_messages m join public.profiles p on p.id = m.sender
      where m.sent_at > now() - interval '7 days'
        and (p_before is null or (m.sent_at, m.id) < (p_before, p_id))
      order by m.sent_at desc, m.id desc limit 40
    ) row_data), '[]'::jsonb));
end $$;

create or replace function public.admin_story_send(p_id uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('settings.manage');
  msg text := btrim(coalesce(p_body, ''), E' \t\n\r');
  sender uuid;
begin
  if p_id is null then raise exception 'missing_id'; end if;
  if char_length(msg) not between 1 and 1000 then raise exception 'invalid_length'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  if exists (select from chat.story_messages where id = p_id) then return; end if;
  sender := support_private.story_admin_sender(actor);
  if sender is null then raise exception 'no_admin_profile'; end if;
  insert into chat.story_messages(id, sender, body) values (p_id, sender, msg);
  perform admin_core.write_audit(actor, 'story.admin_send', 'story', p_id::text, 'Admin group message',
    '{}'::jsonb, jsonb_build_object('chars', char_length(msg)), 'rpc');
  perform realtime.send('{}'::jsonb, 'refresh', 'everyone_story', false);
end $$;

-- Menu access (SQL 73): the two admin functions belong to the Group chat menu; sending is a change, reading is not.
insert into admin_core.menu_map (fn, menu, is_write, need_perm) values
  ('admin_story_feed', 'groupchat', false, false),
  ('admin_story_send', 'groupchat', true, false)
on conflict do nothing;

revoke all on function support_private.bn_digits(text), support_private.story_admin_sender(uuid),
  support_private.story_payout_text(uuid, bigint, text, text, text, timestamptz),
  support_private.story_payout_post(uuid, uuid, bigint, text, text, text),
  support_private.story_payout_trg_cash(), support_private.story_payout_trg_app() from public, anon, authenticated;
revoke all on function public.story_feed(timestamptz, uuid), public.admin_story_feed(timestamptz, uuid), public.admin_story_send(uuid, text) from public, anon;
grant execute on function public.story_feed(timestamptz, uuid), public.admin_story_feed(timestamptz, uuid), public.admin_story_send(uuid, text) to authenticated;
commit;
