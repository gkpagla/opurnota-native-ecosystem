-- Admin-only browser push for incoming support messages. Uses the existing web-push dispatcher/VAPID key.
create table if not exists support_private.admin_push_subscriptions (
  endpoint text primary key check (length(endpoint) <= 2048),
  admin_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  p256dh text not null check (length(p256dh) between 80 and 100),
  auth_secret text not null check (length(auth_secret) between 20 and 32),
  refreshed_at timestamptz not null default now()
);
create index if not exists admin_push_subscriptions_admin on support_private.admin_push_subscriptions(admin_id);
revoke all on support_private.admin_push_subscriptions from public, anon, authenticated;

create or replace function public.admin_save_support_push(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); sid uuid := (auth.jwt()->>'session_id')::uuid;
begin
  if not public.is_admin() or sid is null or not exists (
    select 1 from auth.sessions s where s.id = sid and s.user_id = actor and (s.not_after is null or s.not_after > now())
  ) then raise exception 'Admin session required' using errcode = '42501'; end if;
  if p_endpoint is null or length(p_endpoint) > 2048 or
     p_endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|wns2-by3p\.notify\.windows\.com)/' or
     length(p_p256dh) not between 80 and 100 or length(p_auth) not between 20 and 32 then
    raise exception 'Invalid push subscription';
  end if;
  insert into support_private.admin_push_subscriptions(endpoint, admin_id, session_id, p256dh, auth_secret)
    values(p_endpoint, actor, sid, p_p256dh, p_auth)
    on conflict (endpoint) do update set admin_id = actor, session_id = sid,
      p256dh = excluded.p256dh, auth_secret = excluded.auth_secret, refreshed_at = now();
end $$;
revoke all on function public.admin_save_support_push(text,text,text) from public, anon;
grant execute on function public.admin_save_support_push(text,text,text) to authenticated;

create or replace function support_private.notify_admin_support_push()
returns trigger language plpgsql security definer set search_path = '' as $$
declare devices jsonb; webhook text;
begin
  -- Include the system support message generated for a new deposit request.
  -- Exclude admin replies, withdrawal requests, and payment review/status messages.
  if not (new.sender_id = new.user_id or
    (new.sender_id is null and new.kind = 'payment' and exists (
      select 1 from public.cash_requests r where r.user_id = new.user_id
        and r.kind = 'deposit' and r.status = 'pending'
        and new.source_key = 'cash_request:' || r.id::text
    ))) then return new; end if;
  select jsonb_agg(jsonb_build_object('endpoint', d.endpoint, 'keys',
    jsonb_build_object('p256dh', d.p256dh, 'auth', d.auth_secret))) into devices
  from (select s.* from support_private.admin_push_subscriptions s
    join auth.sessions a on a.id = s.session_id and a.user_id = s.admin_id
    join public.profiles p on p.id = s.admin_id and p.role = 'admin'
    where s.refreshed_at > now() - interval '7 days'
      and (a.not_after is null or a.not_after > now())
    order by s.refreshed_at desc limit 5) d;
  if devices is null then return new; end if;
  select decrypted_secret into webhook from vault.decrypted_secrets where name = 'opurnota_push_webhook' limit 1;
  if webhook is null then return new; end if;
  perform net.http_post(url := 'https://opurnota-bd.vercel.app/api/push',
    body := jsonb_build_object('kind','chat','devices',devices,'tag','admin-support-' || new.id::text),
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || webhook),
    timeout_milliseconds := 5500);
  return new;
exception when others then
  raise warning 'Admin support push unavailable (%)', SQLSTATE;
  return new;
end $$;
revoke all on function support_private.notify_admin_support_push() from public, anon, authenticated;
drop trigger if exists admin_support_message_push on public.support_messages;
create trigger admin_support_message_push after insert on public.support_messages
for each row execute function support_private.notify_admin_support_push();
