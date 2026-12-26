begin;
create table chat.story_settings (
  id boolean primary key default true check(id),
  daily_limit integer check(daily_limit >= 0)
);
insert into chat.story_settings default values;
create table chat.story_usage (
  listener uuid not null, day date not null, used integer not null default 0,
  primary key(listener,day)
);
create table chat.story_messages (
  id uuid primary key, sender uuid not null, body text not null,
  sent_at timestamptz not null default now()
);
create index story_recent on chat.story_messages(sent_at desc,id desc);
alter table chat.story_settings enable row level security;
alter table chat.story_usage enable row level security;
alter table chat.story_messages enable row level security;
revoke all on chat.story_settings, chat.story_messages, chat.story_usage from public, anon, authenticated;

create function public.admin_story_limit(p_limit integer default null)
returns integer language plpgsql security definer set search_path='' as $$
declare actor uuid := admin_core.require('settings.manage');
begin
  if p_limit is not null then
    update chat.story_settings set daily_limit=p_limit where id;
    perform admin_core.write_audit(actor,'story.limit','story','settings','Daily free messages',
      '{}'::jsonb,jsonb_build_object('limit',p_limit),'rpc');
  end if;
  return (select daily_limit from chat.story_settings);
end;
$$;

create function public.story_feed(p_before timestamptz default null, p_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me public.profiles := chat_private.member();
  quota integer := (select daily_limit from chat.story_settings);
  used_count integer := (select used from chat.story_usage where listener=me.id and day=chat_private.today());
begin
  return jsonb_build_object('ready',quota is not null,
    'balance',chat_private.balance(me.id),
    'price',case when me.role='a' then 100 else (chat_private.settings()).listener_price_paisa end,
    'left',case when me.role='b' then greatest(0,quota-coalesce(used_count,0)) else 0 end,
    'messages',coalesce((select jsonb_agg(row_data order by sent_at desc,id desc) from (
      select m.id,m.body,m.sent_at,m.sender,p.nickname,p.avatar_url,p.role
      from chat.story_messages m join public.profiles p on p.id=m.sender
      where m.sent_at > now()-interval '7 days'
        and (p_before is null or (m.sent_at,m.id)<(p_before,p_id))
      order by m.sent_at desc,m.id desc limit 40
    ) row_data),'[]'::jsonb));
end;
$$;

create function public.story_send(p_id uuid,p_body text)
returns void language plpgsql security definer set search_path='' as $$
declare
  me public.profiles := chat_private.member();
  settings chat.settings := chat_private.settings();
  msg text := btrim(coalesce(p_body,''), E' \t\n\r');
  normalized text := translate(lower(msg),'০১২৩৪৫৬৭৮৯','0123456789');
  price integer := 100;
  quota integer;
  today_ date := chat_private.today();
begin
  if p_id is null then raise exception 'missing_id'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  if exists(select from chat.story_messages where id=p_id and sender=me.id and body=msg) then return; end if;
  if chat_private.suspended_until(me.id) is not null then raise exception 'chat_suspended'; end if;
  if char_length(msg)>1000 or chat_private.word_count(msg) not between 1 and settings.max_words then
    raise exception 'invalid_length';
  end if;
  if chat_private.contact_kind(msg) is not null
    or regexp_replace(normalized,'[[:space:].()+-]','','g') ~ '[0-9]{7}'
    or normalized ~ '(https?://|www[.]|[[:alnum:]-]+[.][[:alpha:]]{2,})' then
    raise exception 'contact_blocked';
  end if;
  select daily_limit into quota from chat.story_settings where id for share;
  if quota is null then raise exception 'not_ready'; end if;
  if me.role='b' then
    insert into chat.story_usage(listener,day) values(me.id,today_) on conflict do nothing;
    update chat.story_usage set used=used+1 where listener=me.id and day=today_ and used<quota;
    if found then price := 0; else price := settings.listener_price_paisa; end if;
  end if;
  insert into chat.story_messages(id,sender,body) values(p_id,me.id,msg);
  if price>0 then
    perform support_private.cash_post(me.id,'charge',-price,p_id,'সবাই মিলে গল্প');
    perform support_private.cash_post(null,'platform',price,p_id,'সবাই মিলে গল্প (প্ল্যাটফর্ম)');
  end if;
  perform realtime.send('{}'::jsonb,'refresh','everyone_story',false);
end;
$$;
revoke all on function public.story_feed(timestamptz,uuid),public.story_send(uuid,text),public.admin_story_limit(integer) from public,anon;
grant execute on function public.story_feed(timestamptz,uuid),public.story_send(uuid,text),public.admin_story_limit(integer) to authenticated;
select cron.schedule('expire-everyone-story','* * * * *',$job$
  delete from chat.story_messages where sent_at<=now()-interval '7 days';
  delete from chat.story_usage where day<chat_private.today();
$job$);
commit;
