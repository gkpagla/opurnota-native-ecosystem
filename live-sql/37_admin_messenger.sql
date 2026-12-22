-- Opurnota Admin app (Messenger style): push devices for admins, photo messages, thread reader.
-- NEEDS 36_admin_access_control.sql first (admin_can, admin_core.staff_access, admin_core.staff_roles).
-- Additive only: no money, call billing or Guest/Listener path is touched. Rollback: 37_admin_messenger_rollback.sql
-- 1) admin phones (FCM tokens) 2) permission lookup for another user 3) photo column + private bucket + RPCs
-- 4) thread reader with sender names 5) push triggers (new user message, new deposit/withdraw request).

create schema if not exists admin_push;
revoke all on schema admin_push from public, anon, authenticated;

create table if not exists admin_push.devices (
  token text primary key check (length(token) between 20 and 4096),
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid not null,
  refreshed_at timestamptz not null default now()
);
create index if not exists admin_push_devices_user on admin_push.devices(user_id);
alter table admin_push.devices enable row level security;
revoke all on admin_push.devices from public, anon, authenticated;

-- Same permission rules as public.admin_permissions(), for a given user (used by triggers, where auth.uid() is not the admin).
create or replace function admin_push.perms(p_user uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from public.profiles where id = p_user and role = 'admin') then array[]::text[]
    when exists (select 1 from admin_core.staff_access where user_id = p_user and disabled) then array[]::text[]
    when exists (select 1 from admin_core.staff_roles where user_id = p_user and 'owner' = any(roles))
      then admin_core.role_permissions('owner')
    when exists (select 1 from admin_core.staff_access where user_id = p_user)
      then coalesce((select array(select p from unnest(a.permissions) p where p <> 'staff.manage')
                     from admin_core.staff_access a where a.user_id = p_user), array[]::text[])
    when not exists (select 1 from admin_core.staff_roles where user_id = p_user)
      then case when exists (select 1 from admin_core.staff_roles where 'owner' = any(roles))
                then array[]::text[] else admin_core.role_permissions('owner') end
    else coalesce((select array_agg(distinct permission order by permission)
                   from admin_core.staff_roles s, unnest(s.roles) as r(role),
                        unnest(admin_core.role_permissions(r.role)) as p(permission)
                   where s.user_id = p_user), array[]::text[])
  end;
$$;

-- Live phones of every enabled admin who has the permission (signed-in session, used in the last 30 days).
create or replace function admin_push.tokens_for(p_permission text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(d.token), '[]'::jsonb)
  from admin_push.devices d
  join auth.sessions a on a.id = d.session_id and a.user_id = d.user_id
  where d.refreshed_at > now() - interval '30 days'
    and (a.not_after is null or a.not_after > now())
    and p_permission = any(admin_push.perms(d.user_id));
$$;

create or replace function public.admin_app_push_register(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); sid uuid := (auth.jwt()->>'session_id')::uuid;
begin
  if actor is null or not public.is_admin()
     or not exists (select 1 from auth.sessions where id = sid and user_id = actor) then
    raise exception 'Admin session required' using errcode = '42501';
  end if;
  insert into admin_push.devices(token, user_id, session_id) values (p_token, actor, sid)
  on conflict (token) do update set user_id = actor, session_id = sid, refreshed_at = now();
end $$;

create or replace function public.admin_app_push_unregister(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from admin_push.devices where token = p_token and user_id = auth.uid();
$$;

-- ---------- photo messages ----------
alter table public.support_messages add column if not exists attachment_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('support-photos', 'support-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- Only that user and an admin with support.manage can upload or read photos of that user's chat.
drop policy if exists support_photos_read on storage.objects;
create policy support_photos_read on storage.objects for select to authenticated using (
  bucket_id = 'support-photos' and (
    (storage.foldername(name))[1] = (select auth.uid())::text or (select public.admin_can('support.manage'))));
-- Upload rule for a user's own folder: not blocked and at most 20 uploads per hour (stops filling the bucket with
-- files that are never sent). Admins with support.manage are not limited.
create or replace function public.support_photo_upload_ok(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user = auth.uid() and not support_private.is_blocked(p_user)
    and (select count(*) from storage.objects o where o.bucket_id = 'support-photos' and o.owner = auth.uid()
         and o.created_at > now() - interval '1 hour') < 20;
$$;
revoke all on function public.support_photo_upload_ok(uuid) from public, anon;
grant execute on function public.support_photo_upload_ok(uuid) to authenticated;

drop policy if exists support_photos_insert on storage.objects;
create policy support_photos_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'support-photos' and (
    ((storage.foldername(name))[1] = (select auth.uid())::text and (select public.support_photo_upload_ok((select auth.uid()))))
    or (select public.admin_can('support.manage'))));

-- The photo must already be uploaded under <user_id>/<file>. Same blocked-user and permission rules as send_support_message.
create or replace function public.send_support_photo(p_user_id uuid, p_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or (actor <> p_user_id and not public.admin_can('support.manage')) then
    raise exception 'Support access required' using errcode = '42501';
  end if;
  if p_path is null or p_path !~ ('^' || p_user_id::text || '/[A-Za-z0-9._-]{1,80}$')
     or not exists (select 1 from storage.objects where bucket_id = 'support-photos' and name = p_path) then
    raise exception 'Invalid photo';
  end if;
  insert into public.support_threads (user_id, nickname)
    select id, nickname from public.profiles where id = p_user_id and role in ('a', 'b')
    on conflict (user_id) do nothing;
  perform 1 from public.support_threads where user_id = p_user_id for update;
  if not found then raise exception 'User not found'; end if;
  if actor = p_user_id and support_private.is_blocked(actor) then
    raise exception 'Account blocked' using errcode = '42501';
  end if;
  if (select count(*) from public.support_messages where sender_id = actor and attachment_path is not null
        and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many photos' using errcode = '54000';
  end if;
  perform support_private.post(p_user_id, actor, 'message', 'ছবি', p_path);
  update public.support_messages set attachment_path = p_path where user_id = p_user_id and source_key = p_path;
end $$;

-- ---------- thread reader (admin app): messages with the answering admin's name ----------
create or replace function public.admin_app_thread(p_user uuid, p_before timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform admin_core.require('support.manage');
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id desc), '[]'::jsonb) into result from (
    select m.id, m.sender_id, m.kind, m.body, m.created_at, m.attachment_path, m.expires_at,
      case when m.sender_id is null then 'system' when m.sender_id = p_user then 'user' else 'admin' end as side,
      case when m.sender_id is not null and m.sender_id <> p_user then p.nickname end as admin_name
    from public.support_messages m left join public.profiles p on p.id = m.sender_id
    where m.user_id = p_user and (m.expires_at is null or m.expires_at > now())
      and (p_before is null or m.created_at < p_before)
    order by m.created_at desc, m.id desc limit 50) x;
  return result;
end $$;

-- ---------- push triggers (no message text is sent, only who wrote) ----------
create or replace function admin_push.send(p_permission text, p_kind text, p_target text, p_title text, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare tokens jsonb := admin_push.tokens_for(p_permission); url text; secret text;
begin
  if jsonb_array_length(tokens) = 0 then return; end if;
  select decrypted_secret into url from vault.decrypted_secrets where name = 'opurnota_native_push_url' limit 1;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'opurnota_native_push_secret' limit 1;
  if url is null or secret is null then return; end if;
  perform net.http_post(url := url,
    body := jsonb_build_object('type', p_kind, 'conversation_id', p_target, 'title', p_title, 'sender', p_body, 'tokens', tokens),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secret),
    timeout_milliseconds := 4000);
exception when others then
  raise warning 'Admin push unavailable (%)', sqlstate;
end $$;

create or replace function admin_push.on_support_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.sender_id is not null and new.sender_id = new.user_id then
    perform admin_push.send('support.manage', 'admin_support', new.user_id::text, 'নতুন মেসেজ',
      coalesce((select nickname from public.profiles where id = new.user_id), 'ব্যবহারকারী'));
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists admin_push_support_message on public.support_messages;
create trigger admin_push_support_message after insert on public.support_messages
  for each row execute function admin_push.on_support_message();

create or replace function admin_push.on_cash_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'pending' then
    perform admin_push.send('payouts.read', 'admin_cash', 'cash',
      case when new.kind = 'deposit' then 'নতুন ডিপোজিট রিকুয়েস্ট' else 'নতুন উইথড্র রিকুয়েস্ট' end,
      (new.paisa / 100)::text || ' ৳');
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists admin_push_cash_request on public.cash_requests;
create trigger admin_push_cash_request after insert on public.cash_requests
  for each row execute function admin_push.on_cash_request();

-- New app payout request (payout.requests, live-sql/18) -> same money push.
create or replace function admin_push.on_payout_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'pending' then
    perform admin_push.send('payouts.read', 'admin_cash', 'cash', 'নতুন অ্যাপ পেআউট রিকুয়েস্ট', (new.paisa / 100)::text || ' ৳');
  end if;
  return new;
exception when others then return new;
end $$;
do $t$ begin
  if to_regclass('payout.requests') is not null then
    drop trigger if exists admin_push_payout_request on payout.requests;
    create trigger admin_push_payout_request after insert on payout.requests
      for each row execute function admin_push.on_payout_request();
  end if;
end $t$;

revoke all on function admin_push.perms(uuid), admin_push.tokens_for(text), admin_push.send(text, text, text, text, text),
  admin_push.on_support_message(), admin_push.on_cash_request(), admin_push.on_payout_request() from public, anon, authenticated;
revoke all on function public.admin_app_push_register(text), public.admin_app_push_unregister(text),
  public.send_support_photo(uuid, text), public.admin_app_thread(uuid, timestamptz) from public, anon;
grant execute on function public.admin_app_push_register(text), public.admin_app_push_unregister(text),
  public.send_support_photo(uuid, text), public.admin_app_thread(uuid, timestamptz) to authenticated;
