-- 105 Notification apps list controlled from the server (per method on/off), raw notification store, phone version/problems, latest-version notice. Run after 104.
alter table pay_auto.devices add column if not exists app_version text, add column if not exists problems text, add column if not exists info_at timestamptz;
insert into pay_auto.settings(key,value) values('latest_apk_version','"1.0.1"'),('apk_url','""'),('notif_bkash_on','true'),('notif_nagad_on','true'),('notif_rocket_on','true') on conflict(key) do nothing;
create table if not exists pay_auto.notif_apps(pkg text primary key, method text not null check(method in('bkash','nagad','rocket')), label text, enabled boolean not null default true);
alter table pay_auto.notif_apps enable row level security;
-- package names: Nagad is certain; bKash/Rocket are the usual ones; extra candidates are harmless (only these apps' notifications are ever read). Admin can change by SQL.
insert into pay_auto.notif_apps(pkg,method,label) values
 ('com.konasl.nagad','nagad','Nagad'),
 ('com.bkash.customerapp','bkash','bKash'),
 ('com.bKash.customerapp','bkash','bKash (alt)'),
 ('com.dbbl.mbs.apps.main','rocket','Rocket'),
 ('com.dbbl.rocket','rocket','Rocket (alt)'),
 ('com.dutchbanglabank.nexuspay','rocket','Nexus Pay') on conflict do nothing;
create table if not exists pay_auto.notif_raw(id bigserial primary key, device_id uuid, pkg text, method text, body text, at timestamptz not null default now());
alter table pay_auto.notif_raw enable row level security;
create index if not exists notif_raw_at on pay_auto.notif_raw(at desc);

create or replace function pay_auto.dev(p_hash text) returns uuid language sql security definer set search_path='' as
$$ select id from pay_auto.devices where token_hash=p_hash and active $$;

create or replace function public.pay_auto_config(p_token_hash text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if pay_auto.dev(p_token_hash) is null then raise exception 'bad device' using errcode='42501'; end if;
  return jsonb_build_object(
    'apps',(select coalesce(jsonb_agg(jsonb_build_object('pkg',a.pkg,'method',a.method)),'[]') from pay_auto.notif_apps a
             where a.enabled and coalesce((pay_auto.setting('notif_'||a.method||'_on'))::text::boolean,false)),
    'latest',pay_auto.setting('latest_apk_version')#>>'{}','url',pay_auto.setting('apk_url')#>>'{}',
    'nagad_credit',coalesce((pay_auto.setting('notif_nagad_on'))::text::boolean,false));
end $$;

create or replace function public.pay_auto_device_info(p_token_hash text,p_version text,p_problems text) returns void
language plpgsql security definer set search_path='' as $$
declare d uuid:=pay_auto.dev(p_token_hash);
begin if d is null then raise exception 'bad device' using errcode='42501'; end if;
  update pay_auto.devices set app_version=left(p_version,20),problems=nullif(left(p_problems,300),''),info_at=now() where id=d; end $$;

create or replace function public.pay_auto_store_raw(p_token_hash text,p_items jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare d uuid:=pay_auto.dev(p_token_hash); it jsonb;
begin if d is null then raise exception 'bad device' using errcode='42501'; end if;
  for it in select * from jsonb_array_elements(coalesce(p_items,'[]')) loop
    insert into pay_auto.notif_raw(device_id,pkg,method,body,at) values(d,left(it->>'pkg',80),(select method from pay_auto.notif_apps where pkg=it->>'pkg'),left(it->>'body',500),coalesce((it->>'time')::timestamptz,now()));
  end loop;
  delete from pay_auto.notif_raw where at<now()-interval '30 days'; end $$;

revoke all on function public.pay_auto_config(text),public.pay_auto_device_info(text,text,text),public.pay_auto_store_raw(text,jsonb) from public,anon,authenticated;
grant execute on function public.pay_auto_config(text),public.pay_auto_device_info(text,text,text),public.pay_auto_store_raw(text,jsonb) to service_role;
revoke all on function pay_auto.dev(text) from public,anon,authenticated;

-- Admin: show version/problems and recent raw notifications (for setting bKash/Rocket formats)
create or replace function public.admin_pay_auto_raw() returns jsonb language plpgsql security definer set search_path='' as $$
begin perform admin_core.require('payouts.read');
  return (select coalesce(jsonb_agg(jsonb_build_object('pkg',pkg,'method',method,'body',body,'at',at) order by at desc),'[]') from (select * from pay_auto.notif_raw order by at desc limit 40) r); end $$;
revoke all on function public.admin_pay_auto_raw() from public,anon; grant execute on function public.admin_pay_auto_raw() to authenticated;
create or replace function public.admin_pay_auto_devices() returns jsonb language plpgsql security definer set search_path='' as $$
begin perform admin_core.require('payouts.read');
  return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label,'last_seen',last_seen,'active',active,'version',app_version,'problems',problems,'info_at',info_at)),'[]') from pay_auto.devices); end $$;
revoke all on function public.admin_pay_auto_devices() from public,anon; grant execute on function public.admin_pay_auto_devices() to authenticated;
