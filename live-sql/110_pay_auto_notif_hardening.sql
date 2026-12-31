-- 110 Safer notification credit: close time window, flags, hand approval uses notification, alerts, one-off fix. Run after 109.
create table if not exists pay_auto.user_flags(user_id uuid primary key, level text not null check(level in('notif_wait','manual')), reason text, at timestamptz not null default now());
alter table pay_auto.user_flags enable row level security;
create or replace function pay_auto.credit_notif(p_notif bigint,p_req uuid) returns void
language plpgsql security definer set search_path='' as $$
declare n pay_auto.notifs%rowtype; r public.cash_requests%rowtype;
begin
  select * into n from pay_auto.notifs where id=p_notif for update;
  select * into r from public.cash_requests where id=p_req for update;
  if r.status<>'pending' or n.status in('credited','used') then return; end if;
  update public.cash_requests set paisa=n.paisa,status='approved',method=n.method,ref=r.trx_id,reviewed_at=now(),auto_state='credited_notif' where id=r.id;
  perform support_private.cash_post(r.user_id,'deposit',n.paisa,r.id,'যাচাইকৃত টাকা জমা (অটো)');
  update pay_auto.notifs set status='credited',request_id=r.id where id=n.id;
  perform support_private.post(r.user_id,NULL,'payment','ওয়ালেটে টাকা যোগ হয়েছে।','cash_review:'||r.id::text);
  -- same user, same amount, other pending request: it must not be payable without a warning
  update public.cash_requests set auto_state='sibling_credited' where user_id=r.user_id and kind='deposit' and status='pending' and id<>r.id and paisa=n.paisa and created_at>now()-interval '24 hours';
end $$;
create or replace function pay_auto.try_match_notif(p_notif bigint) returns text
language plpgsql security definer set search_path='' as $$
declare n pay_auto.notifs%rowtype; r public.cash_requests%rowtype; cnt int; lim bigint; nlim bigint;
begin
  select * into n from pay_auto.notifs where id=p_notif for update;
  if not found or n.status in('credited','used') then return 'skip'; end if;
  if n.notif_time < (select d.created_at from pay_auto.devices d where d.id=n.device_id) then
    update pay_auto.notifs set status='suspect',note='before phone start' where id=n.id; return 'suspect'; end if;
  select count(*) into cnt from public.cash_requests q
   where q.kind='deposit' and q.status='pending' and q.trx_method=n.method and q.from_number=n.from_number and q.paisa=n.paisa and q.trx_id is not null
     and n.notif_time between coalesce(q.trx_at,q.created_at)-interval '10 minutes' and coalesce(q.trx_at,q.created_at)+interval '10 minutes';
  if cnt<>1 then return 'wait'; end if;
  if exists(select 1 from pay_auto.user_flags f join public.cash_requests q2 on q2.user_id=f.user_id where q2.kind='deposit' and q2.status='pending' and q2.trx_method=n.method and q2.from_number=n.from_number and q2.paisa=n.paisa) then return 'wait'; end if;  -- flagged user: wait for the SMS / approval            -- none yet, or two requests fit: wait for the SMS (ID decides)
  if (select count(*) from pay_auto.notifs o where o.id<>n.id and o.status in('new','review') and o.method=n.method and o.from_number=n.from_number and o.paisa=n.paisa
        and o.notif_time between n.notif_time-interval '6 hours' and n.notif_time+interval '6 hours')>0 then return 'wait'; end if;  -- two payments same number+amount
  select q.* into r from public.cash_requests q
   where q.kind='deposit' and q.status='pending' and q.trx_method=n.method and q.from_number=n.from_number and q.paisa=n.paisa and q.trx_id is not null
     and n.notif_time between coalesce(q.trx_at,q.created_at)-interval '10 minutes' and coalesce(q.trx_at,q.created_at)+interval '10 minutes' for update;
  if exists(select 1 from public.cash_requests a where a.user_id=r.user_id and a.kind='deposit' and a.status='approved' and a.id<>r.id and a.paisa=n.paisa
              and a.reviewed_at>=n.notif_time and a.created_at>=n.notif_time-interval '6 hours'
              and not exists(select 1 from pay_auto.sms x where x.request_id=a.id and x.status='credited')
              and not exists(select 1 from pay_auto.notifs y where y.request_id=a.id and y.status='credited')) then
    update pay_auto.notifs set status='suspect',request_id=r.id,note='possible already added' where id=n.id; return 'suspect'; end if;
  if coalesce((pay_auto.setting('auto_enabled'))::text::boolean,false) is not true then
    update pay_auto.notifs set status='review',request_id=r.id,note='auto off' where id=n.id; return 'review'; end if;
  lim:=(pay_auto.setting('approval_limit_paisa'))::text::bigint; nlim:=(pay_auto.setting('notif_limit_paisa'))::text::bigint;
  if n.paisa>nlim or ((pay_auto.setting('approval_on'))::text::boolean and n.paisa>lim) then return 'wait'; end if;   -- big amounts wait for the SMS path
  perform pay_auto.credit_notif(n.id,r.id);
  return 'credited';
end $$;
create or replace function pay_auto.try_match(p_sms bigint) returns text
language plpgsql security definer set search_path='' as $$
declare s pay_auto.sms%rowtype; r public.cash_requests%rowtype; lim bigint; why text; other uuid;
begin
  select * into s from pay_auto.sms where id=p_sms for update;
  if not found or s.status in('credited','used') then return 'skip'; end if;
  select * into r from public.cash_requests
   where kind='deposit' and trx_method=s.method and trx_id=s.trx_id for update;
  if not found then
    -- ID differs from what the user typed? A notification-credited request with the same number+amount and no matching SMS => alert Admin
    if s.sender_no is not null then
      select q.id into other from public.cash_requests q where q.kind='deposit' and q.auto_state='credited_notif' and q.trx_method=s.method
         and q.from_number=s.sender_no and q.paisa=s.paisa and s.sms_time between q.created_at-interval '6 hours' and q.reviewed_at+interval '1 hour'
         and not exists(select 1 from pay_auto.sms z where z.request_id=q.id and z.id<>s.id) limit 1;
      if other is not null then
        update pay_auto.sms set status='suspect',request_id=other,note='id differs from credited payment' where id=s.id;
        update public.cash_requests set auto_state='id_mismatch' where id=other;
        insert into pay_auto.user_flags(user_id,level,reason) select q.user_id,'notif_wait','sms id differs from credited payment' from public.cash_requests q where q.id=other on conflict(user_id) do nothing;
        return 'suspect'; end if;
    end if;
    update pay_auto.sms set status='unmatched' where id=s.id; return 'unmatched';
  end if;
  if r.status<>'pending' then
    update pay_auto.sms set status='used',request_id=r.id,note='request already processed' where id=s.id;
    return 'used';
  end if;
  why:=null;
  if s.sms_time < (select d.created_at from pay_auto.devices d where d.id=s.device_id) then why:='before phone start';
  elsif r.auto_state='sibling_credited' then why:='sibling credited';
  elsif exists(select 1 from pay_auto.user_flags f where f.user_id=r.user_id and f.level='manual') then why:='user needs approval';
  elsif r.from_number is not null and s.sender_no is not null and r.from_number<>s.sender_no then why:='sender number differs';
  elsif exists(select 1 from pay_auto.notifs y where y.status='credited' and y.method=s.method and y.from_number=coalesce(s.sender_no,r.from_number) and y.paisa=s.paisa
               and y.request_id<>r.id and y.notif_time between s.sms_time-interval '30 minutes' and s.sms_time+interval '30 minutes') then why:='already credited via notification';
  elsif exists(select 1 from public.cash_requests a where a.user_id=r.user_id and a.kind='deposit' and a.status='approved'
                 and a.id<>r.id and a.paisa=s.paisa and a.reviewed_at>=s.sms_time and a.created_at>=s.sms_time-interval '6 hours'
                 and not exists(select 1 from pay_auto.sms x where x.request_id=a.id and x.status='credited')
                 and not exists(select 1 from pay_auto.notifs y where y.request_id=a.id and y.status='credited')) then why:='possible already added';
  elsif s.sms_time < r.created_at - interval '6 hours' or s.sms_time > now()+interval '5 minutes' then why:='time mismatch';
  elsif s.paisa<>r.paisa then why:='amount mismatch';
  elsif s.balance_paisa is not null and (s.balance_paisa < s.paisa or (
      exists(select 1 from pay_auto.balances b where b.method=s.method and b.sms_time between s.sms_time-interval '14 days' and s.sms_time
             and not (b.balance_paisa=s.balance_paisa and b.sms_time=s.sms_time))
      and not exists(select 1 from pay_auto.balances b where b.method=s.method and b.balance_paisa=s.balance_paisa-s.paisa
             and b.sms_time between s.sms_time-interval '14 days' and s.sms_time+interval '1 minute')
      -- gap rule: money the owner SPENT between two payments (an outgoing SMS we never saw) only lowers the balance.
      -- So the new balance may be LOWER than (last known balance + this payment), never HIGHER.
      and not coalesce(s.balance_paisa <= (select b.balance_paisa from pay_auto.balances b where b.method=s.method and b.sms_time<s.sms_time
             and b.sms_time>s.sms_time-interval '14 days' order by b.sms_time desc limit 1)+s.paisa,false))) then why:='balance mismatch';
  end if;
  if why is not null then
    update pay_auto.sms set status='suspect',request_id=r.id,note=why where id=s.id;
    update public.cash_requests set auto_state='review' where id=r.id; return 'suspect';
  end if;
  if coalesce((pay_auto.setting('auto_enabled'))::text::boolean,false) is not true then
    update pay_auto.sms set status='review',request_id=r.id,note='auto off' where id=s.id;
    update public.cash_requests set auto_state='review' where id=r.id; return 'review';
  end if;
  lim:=(pay_auto.setting('approval_limit_paisa'))::text::bigint;
  if (pay_auto.setting('approval_on'))::text::boolean and s.paisa>lim then
    update pay_auto.sms set status='review',request_id=r.id,note='over limit' where id=s.id;
    update public.cash_requests set auto_state='review' where id=r.id; return 'review';
  end if;
  perform pay_auto.credit(s.id,r.id,null);
  return 'credited';
end $$;
create or replace function pay_auto.on_manual_deposit() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  begin
    update pay_auto.sms set status='used',request_id=new.id,note='manual approval'
     where id=(select x.id from pay_auto.sms x where x.status in('new','unmatched','review','suspect') and x.method=new.method and x.paisa=new.paisa
               and x.sms_time between new.created_at-interval '6 hours' and coalesce(new.reviewed_at,now())+interval '10 minutes'
               order by abs(extract(epoch from x.sms_time-new.created_at)) limit 1);
    update pay_auto.notifs set status='used',request_id=new.id,note='manual approval'
     where id=(select y.id from pay_auto.notifs y where y.status in('new','review','suspect') and y.paisa=new.paisa
               and (new.from_number is null or y.from_number=new.from_number)
               and y.notif_time between new.created_at-interval '12 hours' and coalesce(new.reviewed_at,now())+interval '10 minutes'
               order by abs(extract(epoch from y.notif_time-new.created_at)) limit 1);
  exception when others then null;
  end;
  return new;
end $$;
create or replace function pay_auto.ingest(p_token_hash text,p_items jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d pay_auto.devices%rowtype; it jsonb; sid bigint; nid bigint; n int:=0; c int:=0; fn text;
begin
  select * into d from pay_auto.devices where token_hash=p_token_hash and active;
  if not found then raise exception 'bad device' using errcode='42501'; end if;
  update pay_auto.devices set last_seen=now() where id=d.id;
  for it in select * from jsonb_array_elements(coalesce(p_items,'[]')) loop
    if nullif(it->>'balance','') is not null then
      insert into pay_auto.balances(method,balance_paisa,sms_time) values(it->>'method',(it->>'balance')::bigint,(it->>'time')::timestamptz) on conflict do nothing;
    end if;
  end loop;
  for it in select * from jsonb_array_elements(coalesce(p_items,'[]')) loop
    if it->>'type'='notif' then
      fn:=pay_auto.num(it->>'from_number');
      continue when fn !~ '^01[0-9]{9}$';
      continue when exists(select 1 from pay_auto.notifs o where o.device_id=d.id and o.from_number=fn and o.paisa=(it->>'paisa')::bigint
                           and abs(extract(epoch from o.notif_time-(it->>'time')::timestamptz))<120);   -- same notification posted/updated twice
      insert into pay_auto.notifs(device_id,method,paisa,from_number,notif_time,raw)
        values(d.id,'nagad',(it->>'paisa')::bigint,fn,(it->>'time')::timestamptz,left(it->>'raw',300)) returning id into nid;
      n:=n+1; if pay_auto.try_match_notif(nid)='credited' then c:=c+1; end if;
      continue;
    end if;
    continue when coalesce(it->>'type','pay')<>'pay';
    insert into pay_auto.sms(device_id,method,trx_id,paisa,from_number,balance_paisa,sms_time,raw,sender_no)
    values(d.id,it->>'method',pay_auto.canon(it->>'trx'),(it->>'paisa')::bigint,it->>'from',nullif(it->>'balance','')::bigint,
           (it->>'time')::timestamptz,left(it->>'raw',600),nullif(pay_auto.num(it->>'sender_no'),''))
    on conflict(method,trx_id) do nothing returning id into sid;
    if sid is not null then n:=n+1; if pay_auto.try_match(sid)='credited' then c:=c+1; end if; end if;
  end loop;
  for sid in select id from pay_auto.sms where status='suspect' and note='balance mismatch' and received_at>now()-interval '24 hours' loop
    if pay_auto.try_match(sid)='credited' then c:=c+1; end if;
  end loop;
  -- waiting notifications whose request just got its ID, or whose twin cleared: retry
  for nid in select id from pay_auto.notifs where status='new' and received_at>now()-interval '6 hours' loop
    if pay_auto.try_match_notif(nid)='credited' then c:=c+1; end if;
  end loop;
  -- sweep: credited by notification but the SMS with that ID never came, and users with several IDs that never matched
  insert into pay_auto.user_flags(user_id,level,reason)
    select r.user_id,'notif_wait','credited by notification, SMS with that ID never arrived' from public.cash_requests r
     where r.auto_state in('credited_notif') and r.reviewed_at<now()-interval '45 minutes' and r.reviewed_at>now()-interval '3 days'
       and not exists(select 1 from pay_auto.sms x where x.request_id=r.id or (x.method=r.trx_method and x.trx_id=r.trx_id))
    on conflict(user_id) do nothing;
  update public.cash_requests r set auto_state='unconfirmed' where r.auto_state='credited_notif' and r.reviewed_at<now()-interval '45 minutes' and r.reviewed_at>now()-interval '3 days'
     and not exists(select 1 from pay_auto.sms x where x.request_id=r.id or (x.method=r.trx_method and x.trx_id=r.trx_id));
  insert into pay_auto.user_flags(user_id,level,reason)
    select q.user_id,'manual','3 or more IDs never matched an SMS in 24h' from public.cash_requests q
     where q.kind='deposit' and q.status='pending' and q.trx_id is not null and q.trx_at between now()-interval '24 hours' and now()-interval '30 minutes'
       and not exists(select 1 from pay_auto.sms x where x.method=q.trx_method and x.trx_id=q.trx_id)
     group by q.user_id having count(*)>=3
    on conflict(user_id) do update set level='manual',reason=excluded.reason;
  return jsonb_build_object('saved',n,'credited',c,
    'waiting',(select count(*) from public.cash_requests where kind='deposit' and status='pending' and auto_state='waiting' and trx_at>now()-interval '30 minutes'));
end $$;
create or replace function public.admin_pay_auto_get() returns jsonb
language plpgsql security definer set search_path='' as $$
begin perform admin_core.require('payouts.read');
  return jsonb_build_object(
   'settings',(select jsonb_object_agg(key,value) from pay_auto.settings),
   'devices',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label,'last_seen',last_seen,'active',active)),'[]') from pay_auto.devices),
   'today',(select coalesce(jsonb_agg(jsonb_build_object('method',method,'total',t,'n',n)),'[]') from
      (select method,sum(paisa) t,count(*) n from (select method,paisa from pay_auto.sms where status='credited' and received_at>=date_trunc('day',now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka'
        union all select method,paisa from pay_auto.notifs where status='credited' and received_at>=date_trunc('day',now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka') u group by 1) x),
   'held',(select coalesce(jsonb_agg(h order by (h->>'at') desc),'[]') from (
      select jsonb_build_object('sms_id',id,'method',method,'trx',trx_id,'paisa',paisa,'note',note,'request_id',request_id,'at',sms_time) h from pay_auto.sms where status in('review','suspect')
      union all select jsonb_build_object('sms_id',null,'method',method,'trx',from_number,'paisa',paisa,'note',note,'request_id',request_id,'at',notif_time) from pay_auto.notifs where status in('review','suspect')
      union all select jsonb_build_object('sms_id',null,'method',r.trx_method,'trx',r.trx_id,'paisa',r.paisa,'note',case r.auto_state when 'unconfirmed' then 'credited via notification, SMS never confirmed' else 'id differs from credited payment' end,'request_id',r.id,'at',r.reviewed_at)
         from public.cash_requests r where r.auto_state in('unconfirmed','id_mismatch') and r.reviewed_at>now()-interval '7 days') z),
   'orphans',(select coalesce(jsonb_agg(jsonb_build_object('sms_id',id,'method',method,'trx',trx_id,'paisa',paisa,'at',sms_time) order by id desc),'[]') from (select * from pay_auto.sms where status='unmatched' order by id desc limit 50) o));
end $$;
create or replace function public.admin_pay_auto_pending() returns jsonb
language plpgsql security definer set search_path='' as $$
declare show_phone boolean:=true; auto_on boolean; lim bigint; nlim bigint; apr boolean; out jsonb:='[]'; r record; s pay_auto.sms%rowtype; n pay_auto.notifs%rowtype;
        reason text; arrived text; detail text; c int;
begin
  perform admin_core.require('payouts.read');
  begin perform admin_core.require('users.read'); exception when others then show_phone:=false; end;
  auto_on:=coalesce((pay_auto.setting('auto_enabled'))::text::boolean,false); apr:=coalesce((pay_auto.setting('approval_on'))::text::boolean,false);
  lim:=(pay_auto.setting('approval_limit_paisa'))::text::bigint; nlim:=(pay_auto.setting('notif_limit_paisa'))::text::bigint;
  for r in select q.*,p.nickname,p.phone from public.cash_requests q left join public.profiles p on p.id=q.user_id
           where q.kind='deposit' and q.status='pending' and q.created_at>now()-interval '7 days' order by q.created_at desc limit 100 loop
    reason:=null; arrived:='no'; detail:=null;
    if r.auto_state='sibling_credited' then reason:='sibling'; arrived:='maybe'; detail:='একই ইউজারের একই অঙ্কের আরেকটা রিকোয়েস্টে টাকা যোগ হয়ে গেছে';
    elsif r.trx_id is null then reason:='no_id';
    elsif r.trx_id ~ '^(880)?1?[0-9]{10,11}$' and r.trx_id ~ '^[0-9]+$' and (pay_auto.num(r.trx_id) ~ '^01[0-9]{9}$') then reason:='phone_id';
    else
      select * into s from pay_auto.sms x where x.method=r.trx_method and x.trx_id=r.trx_id;
      if found then
        arrived:='yes';
        reason:=case coalesce(s.note,'') when 'over limit' then 'over_limit' when 'balance mismatch' then 'balance_mismatch' when 'time mismatch' then 'time_mismatch'
           when 'amount mismatch' then 'amount_mismatch' when 'before phone start' then 'before_phone' when 'possible already added' then 'possible_added'
           when 'sender number differs' then 'sender_differs' when 'auto off' then 'auto_off' when 'already credited via notification' then 'notif_other' else 'sms_held' end;
        if s.status='unmatched' then reason:='sms_held'; end if;
        detail:='SMS এসেছে: '||(s.paisa/100)||' টাকা';
      else
        -- no SMS with this ID: did a notification with this number+amount arrive?
        select * into n from pay_auto.notifs y where y.method='nagad' and r.trx_method='nagad' and y.from_number=r.from_number and y.paisa=r.paisa
           and y.status in('new','review','suspect') and y.notif_time>r.created_at-interval '6 hours' order by y.notif_time desc limit 1;
        if found then
          arrived:='yes';
          select count(*) into c from public.cash_requests q where q.kind='deposit' and q.status='pending' and q.id<>r.id and q.trx_method=r.trx_method and q.from_number=r.from_number and q.paisa=r.paisa;
          reason:=case when n.note='before phone start' then 'before_phone' when n.note='possible already added' then 'possible_added'
                  when c>0 then 'two_same' when not auto_on then 'auto_off' when n.paisa>nlim then 'over_notif_limit' when apr and n.paisa>lim then 'over_limit' else 'notif_waiting' end;
          detail:='নগদ নোটিফিকেশন এসেছে: '||(n.paisa/100)||' টাকা';
        else
          -- same amount arrived under another method or number? (possibility only)
          select 'nagad '||coalesce(y.from_number,''),y.paisa into detail,c from pay_auto.notifs y where y.paisa=r.paisa and y.status in('new','review','suspect') and y.request_id is null
             and (r.trx_method<>'nagad' or y.from_number is distinct from r.from_number) and y.notif_time>r.created_at-interval '6 hours' order by y.notif_time desc limit 1;
          if found then arrived:='maybe'; reason:='maybe_other'; detail:='একই অঙ্কের টাকা ('||(c/100)||') '||detail||' থেকে এসেছে';
          else
            select 'SMS '||x.method||' '||x.trx_id into detail from pay_auto.sms x where x.paisa=r.paisa and x.status in('unmatched','suspect') and x.sms_time>r.created_at-interval '6 hours'
              and (x.method is distinct from r.trx_method or x.trx_id is distinct from r.trx_id) order by x.sms_time desc limit 1;
            if found then arrived:='maybe'; reason:='maybe_other'; detail:='একই অঙ্কের টাকা এসেছে ('||detail||')';
            else reason:=case when not auto_on then 'auto_off' else 'nothing' end; end if;
          end if;
        end if;
      end if;
    end if;
    out:=out||jsonb_build_object('request_id',r.id,'name',coalesce(r.nickname,''),'phone',case when show_phone then r.phone end,'paisa',r.paisa,
      'method',r.trx_method,'trx',r.trx_id,'from_number',r.from_number,'created',r.created_at,'trx_at',r.trx_at,'reason',reason,'arrived',arrived,'detail',detail);
  end loop;
  return out;
end $$;
revoke all on function public.admin_pay_auto_pending() from public,anon;
grant execute on function public.admin_pay_auto_pending() to authenticated;

-- one-off: notification 2 belongs to a payment an admin already approved by hand (request saved under another method). Mark it used; no balance or request is changed.
update pay_auto.notifs set status='used',note='manual approval (other method)' where id=2 and paisa=10000 and status='new';
revoke all on all functions in schema pay_auto from public,anon,authenticated;
revoke all on function public.admin_pay_auto_get() from public,anon; grant execute on function public.admin_pay_auto_get() to authenticated;
revoke all on function public.admin_pay_auto_pending() from public,anon; grant execute on function public.admin_pay_auto_pending() to authenticated;
