-- Owner-authorized presence only. No money/chat/booking policy or Listener switch changes.
-- Requires existing native_push, chat, Vault, pg_cron and pg_net installation.
create table if not exists native_push.presence_acks (
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid not null,
  seen_at timestamptz,
  primary key (user_id, session_id)
);
alter table native_push.presence_acks enable row level security;
revoke all on native_push.presence_acks from public, anon, authenticated;

create or replace function public.native_presence_ack(p_token text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); sid uuid := (auth.jwt()->>'session_id')::uuid; actor_role text;
begin
  select role into actor_role from public.profiles where id = actor;
  if actor is null or actor_role is null or actor_role not in ('a','b') or support_private.is_blocked(actor)
    or not exists (select 1 from auth.sessions s where s.id = sid and s.user_id = actor
      and (s.not_after is null or s.not_after > now())) then
    raise exception 'Active session required' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':' || sid::text, 0));
  if p_token is not null and not exists(select 1 from native_push.devices d
    where d.token=p_token and d.user_id=actor and d.session_id=sid) then
    raise exception 'Registered device required' using errcode = '42501';
  end if;
  insert into native_push.presence_acks(user_id, session_id, seen_at) values (actor, sid, now())
    on conflict (user_id, session_id) do update set seen_at = now();
  if actor_role = 'a' then
    insert into chat.guest_seen(user_id, seen_at) values (actor, now())
      on conflict (user_id) do update set seen_at = now();
  end if;
end $$;
revoke all on function public.native_presence_ack(text) from public, anon;
grant execute on function public.native_presence_ack(text) to authenticated;

-- Includes existing foreground clients. A stale JWT cannot revive a logged-out session.
create or replace function public.chat_guest_ping() returns void
language sql security definer set search_path = '' as $$ select public.native_presence_ack(); $$;

create or replace function native_push.presence_online(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from native_push.presence_acks p join auth.sessions s
      on s.id = p.session_id and s.user_id = p.user_id
    where p.user_id = p_user and p.seen_at > now() - interval '2 minutes'
      and (s.not_after is null or s.not_after > now())
  );
$$;
revoke all on function native_push.presence_online(uuid) from public, anon, authenticated;

-- Keep an offline tombstone: removal of the last native token must not fall back to a stale
-- Listener heartbeat or an old push subscription. Never update public.presence.is_online.
create or replace function public.native_push_forget_tokens(p_tokens text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare d record;
begin
  for d in delete from native_push.devices where token = any(p_tokens) returning user_id, session_id loop
    perform pg_advisory_xact_lock(hashtextextended(d.user_id::text || ':' || d.session_id::text, 0));
    if not exists (select 1 from native_push.devices x where x.user_id=d.user_id and x.session_id=d.session_id) then
      insert into native_push.presence_acks(user_id,session_id,seen_at) values(d.user_id,d.session_id,null)
        on conflict(user_id,session_id) do update set seen_at=null;
      if not native_push.presence_online(d.user_id) then delete from chat.guest_seen where user_id=d.user_id; end if;
    end if;
  end loop;
end $$;
revoke all on function public.native_push_forget_tokens(text[]) from public, anon, authenticated;
grant execute on function public.native_push_forget_tokens(text[]) to service_role;

create or replace function public.native_push_unregister(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from native_push.devices where token=p_token and user_id=auth.uid()) then
    perform public.native_push_forget_tokens(array[p_token]);
  end if;
end $$;

create or replace function public.chat_guest_offline() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text || ':' || (auth.jwt()->>'session_id'), 0));
  update native_push.presence_acks set seen_at=null where user_id=auth.uid()
    and session_id=(auth.jwt()->>'session_id')::uuid;
  if not native_push.presence_online(auth.uid()) then delete from chat.guest_seen where user_id=auth.uid(); end if;
end $$;

-- Preserve Listener's manual status and the legacy web-only reachability rule.
-- Once a user has acknowledged with the new mechanism, reachability requires a fresh ack.
create or replace function support_private.presence_reachable(p_user uuid, p_seen timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select case when exists(select 1 from native_push.presence_acks where user_id=p_user)
    then native_push.presence_online(p_user)
    else coalesce(p_seen > now()-interval '75 seconds',false) or exists (
      select 1 from support_private.push_subscriptions s join auth.sessions a
        on a.id=s.session_id and a.user_id=s.user_id
      where s.user_id=p_user and s.refreshed_at > now()-interval '7 days'
        and (a.not_after is null or a.not_after > now())
    ) or exists (select 1 from native_push.live_tokens(p_user)) end;
$$;

-- Replace only the Guest liveness CTE in the verified live chat_contacts body.
-- Abort if its shape changed instead of overwriting newer chat rules.
do $$
declare body text; old_cte text := $old$select g.user_id as gid, g.seen_at as at from chat.guest_seen g where g.seen_at > now() - interval '1 minute'$old$;
begin
  body := pg_get_functiondef('public.chat_contacts()'::regprocedure);
  if position(old_cte in body)=0 then raise exception 'chat_contacts presence patch mismatch'; end if;
  body := replace(body,old_cte,$new$select a.user_id as gid, max(a.seen_at) as at
    from native_push.presence_acks a join auth.sessions s on s.id=a.session_id and s.user_id=a.user_id
    where a.seen_at > now()-interval '2 minutes' and (s.not_after is null or s.not_after > now())
    group by a.user_id$new$);
  body := replace(body,'Guest online only while the app reports in (every 15 s): within 1 minute.',
    'Online = foreground or background ack in the last 2 minutes, with a live session.');
  execute body;
end $$;

create or replace function native_push.ping_presence() returns integer
language plpgsql security definer set search_path = '' as $$
declare push_url text; secret text; batch record; batches integer := 0;
begin
  select decrypted_secret into push_url from vault.decrypted_secrets where name='opurnota_native_push_url' limit 1;
  select decrypted_secret into secret from vault.decrypted_secrets where name='opurnota_native_push_secret' limit 1;
  if push_url is null or secret is null then raise exception 'Native push Vault configuration missing'; end if;
  for batch in
    select jsonb_agg(t.token) as tokens from (
      select d.token, (row_number() over(order by d.token)-1)/50 as batch_id
      from native_push.devices d join auth.sessions s on s.id=d.session_id and s.user_id=d.user_id
      join public.profiles p on p.id=d.user_id
      where d.app in ('guest','listener') and p.role in ('a','b')
        and (s.not_after is null or s.not_after>now()) and not support_private.is_blocked(d.user_id)
    ) t group by t.batch_id
  loop
    perform net.http_post(url:=push_url,
      headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||secret),
      body:=jsonb_build_object('type','presence_ping','tokens',batch.tokens),timeout_milliseconds:=30000);
    batches := batches+1;
  end loop;
  return batches;
end $$;
revoke all on function native_push.ping_presence() from public, anon, authenticated;
select cron.schedule('native-presence-ping-v1','*/5 * * * *','select native_push.ping_presence();');
