-- Copied from live (already applied by GK). Skips call summaries; pushes admin devices on user support messages.
CREATE OR REPLACE FUNCTION support_private.notify_admin_support_push()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare devices jsonb; webhook text;
begin
  -- Automatic call summaries are not user messages.
  if new.source_key like 'call\_summary:%' then return new; end if;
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
end $function$;
