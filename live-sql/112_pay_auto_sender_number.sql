-- 112 Sender number required for bKash and Rocket too (as for Nagad). Run after 110. Safe before the new web/app is live: requests made earlier are not held.
alter table pay_auto.sms add column if not exists sender_tail text;
insert into pay_auto.settings(key,value) values('number_required_since',to_jsonb(now()::text)) on conflict(key) do nothing;
create or replace function pay_auto.rocket_ok(f text,tail text) returns boolean language sql immutable set search_path='' as $$
  -- Rocket SMS shows 3 digits (A/C:***996) = the last 2 digits of the phone number + Rocket's check digit.
  -- 11-digit number: its last 2 digits must equal the first 2 of the tail. 12-digit Rocket number (with check digit): all 3 must match.
  select case length(d) when 11 then right(d,2)=left(tail,2) when 12 then right(d,3)=tail else false end
  from (select regexp_replace(coalesce(f,''),'[^0-9]','','g') d) x $$;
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
  elsif r.from_number is null and s.method in('bkash','rocket') and r.created_at>=coalesce((pay_auto.setting('number_required_since'))#>>'{}','2999-01-01')::timestamptz then why:='number not given';
  elsif r.from_number is not null and s.sender_no is null and s.sender_tail is null then why:='sms has no number';
  elsif r.from_number is not null and ((s.method<>'rocket' and s.sender_no is not null and r.from_number<>s.sender_no)
        or (s.method='rocket' and s.sender_tail is not null and not pay_auto.rocket_ok(r.from_number,s.sender_tail))) then why:='sender number differs';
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
create or replace function pay_auto.submit_core(p_request uuid,p_method text,p_trx text,p_from text,p_actor uuid) returns text
language plpgsql security definer set search_path='' as $$
declare actor uuid:=p_actor; t text:=pay_auto.canon(p_trx); num text:=pay_auto.num(p_from); r public.cash_requests%rowtype; sid bigint; res text; nid bigint;
begin
  if actor is null then raise exception 'login required' using errcode='42501'; end if;
  if p_method='rocket' then num:=regexp_replace(coalesce(p_from,''),'[^0-9]','','g'); if length(num)>12 and left(num,2)='88' then num:=substr(num,3); end if; end if;
  if p_method not in('bkash','nagad','rocket') or t !~ '^[A-Z0-9]{6,20}$' then return 'invalid'; end if;
  -- a phone number, or an ID that does not fit the chosen method, is refused (not counted as an attempt)
  if pay_auto.num(p_trx) ~ '^01[0-9]{9}$' or t ~ '^[0-9]{11}$' then return 'bad_id'; end if;
  if p_method='rocket' and t !~ '^[0-9]{6,20}$' then return 'bad_id'; end if;
  if p_method in('bkash','nagad') and t ~ '^[0-9]+$' then return 'bad_id'; end if;
  if p_method in('bkash','nagad') and p_from is not null and num !~ '^01[0-9]{9}$' then return 'need_number'; end if;
  if p_method='rocket' and p_from is not null and num !~ '^01[0-9]{9,10}$' then return 'need_number'; end if;
  if p_from is null and p_method='nagad' then return 'need_number'; end if;
  if (select count(*) from pay_auto.attempts where user_id=actor and at>now()-interval '10 minutes')>=5
     or (select count(*) from pay_auto.attempts where user_id=actor and at>now()-interval '24 hours')>=15 then return 'locked'; end if;
  insert into pay_auto.attempts(user_id) values(actor);
  select * into r from public.cash_requests where id=p_request and user_id=actor and kind='deposit' for update;
  if not found or r.status<>'pending' then return 'invalid'; end if;
  if exists(select 1 from public.cash_requests where trx_method=p_method and trx_id=t and id<>r.id) then return 'used'; end if;
  update public.cash_requests set trx_method=p_method,trx_id=t,trx_at=now(),auto_state='waiting',from_number=case when p_from is null then null else num end where id=r.id;
  select id into sid from pay_auto.sms where method=p_method and trx_id=t;
  if sid is not null then res:=pay_auto.try_match(sid); if res='credited' then return 'credited'; end if; end if;
  if p_method='nagad' and p_from is not null then
    for nid in select n.id from pay_auto.notifs n where n.method='nagad' and n.from_number=num and n.paisa=r.paisa and n.status in('new','review','suspect')
               order by n.notif_time desc limit 3 loop
      if pay_auto.try_match_notif(nid)='credited' then return 'credited'; end if;
    end loop;
  end if;
  return 'waiting';
end $$;
create or replace function public.pay_submit_trx(p_request uuid,p_method text,p_trx text,p_from text) returns text
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'login required' using errcode='42501'; end if;
  if p_from is null or length(trim(p_from))<10 then return 'need_number'; end if;   -- the number is required for all three methods
  return pay_auto.submit_core(p_request,p_method,p_trx,p_from,auth.uid());
end $$;
revoke all on function public.pay_submit_trx(uuid,text,text,text) from public,anon;
grant execute on function public.pay_submit_trx(uuid,text,text,text) to authenticated;

-- old app versions (3 arguments, no number): bKash/Rocket are attached WITHOUT a number and then wait for Admin approval ('number not given'). Nagad needs the new page.
create or replace function public.pay_submit_trx(p_request uuid,p_method text,p_trx text) returns text
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'login required' using errcode='42501'; end if;
  if p_method='nagad' then return 'invalid'; end if;
  return pay_auto.submit_core(p_request,p_method,p_trx,null,auth.uid());
end $$;
revoke all on function public.pay_submit_trx(uuid,text,text) from public,anon;
grant execute on function public.pay_submit_trx(uuid,text,text) to authenticated;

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
    insert into pay_auto.sms(device_id,method,trx_id,paisa,from_number,balance_paisa,sms_time,raw,sender_no,sender_tail)
    values(d.id,it->>'method',pay_auto.canon(it->>'trx'),(it->>'paisa')::bigint,it->>'from',nullif(it->>'balance','')::bigint,
           (it->>'time')::timestamptz,left(it->>'raw',600),nullif(pay_auto.num(it->>'sender_no'),''),nullif(regexp_replace(coalesce(it->>'sender_tail',''),'[^0-9]','','g'),''))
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
  -- sweep: only real evidence holds a user. A missing Nagad SMS alone is NOT evidence (Nagad SMS often never comes).
  -- Evidence: 3 or more submitted IDs, older than 2 hours, for which neither an SMS nor a matching notification ever arrived.
  insert into pay_auto.user_flags(user_id,level,reason)
    select q.user_id,'manual','3 or more IDs with no SMS and no notification in 24h' from public.cash_requests q
     where q.kind='deposit' and q.status='pending' and q.trx_id is not null and q.trx_at between now()-interval '24 hours' and now()-interval '2 hours'
       and not exists(select 1 from pay_auto.sms x where x.method=q.trx_method and x.trx_id=q.trx_id)
       and not exists(select 1 from pay_auto.notifs y where y.method=q.trx_method and y.from_number=q.from_number and y.paisa=q.paisa and y.notif_time>q.trx_at-interval '10 minutes')
     group by q.user_id having count(*)>=3
    on conflict(user_id) do update set level='manual',reason=excluded.reason;
  return jsonb_build_object('saved',n,'credited',c,
    'waiting',(select count(*) from public.cash_requests where kind='deposit' and status='pending' and auto_state='waiting' and trx_at>now()-interval '30 minutes'));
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
           when 'sender number differs' then 'sender_differs' when 'number not given' then 'no_number' when 'sms has no number' then 'sms_no_number' when 'auto off' then 'auto_off' when 'already credited via notification' then 'notif_other' else 'sms_held' end;
        if s.status='unmatched' then reason:='sms_held'; end if;
        detail:='SMS এসেছে: '||(s.paisa/100)||' টাকা';
      else
        -- no SMS with this ID: did a notification with this number+amount arrive?
        select * into n from pay_auto.notifs y where y.method='nagad' and r.trx_method='nagad' and y.from_number=r.from_number and y.paisa=r.paisa
           and y.status in('new','review','suspect') and y.notif_time>r.created_at-interval '6 hours' order by y.notif_time desc limit 1;
        if found then
          arrived:='yes';
          select count(*) into c from public.cash_requests q where q.kind='deposit' and q.status='pending' and q.id<>r.id and q.trx_method=r.trx_method and q.from_number=r.from_number and q.paisa=r.paisa;
          reason:=case when n.notif_time not between coalesce(r.trx_at,r.created_at)-interval '10 minutes' and coalesce(r.trx_at,r.created_at)+interval '10 minutes' then 'late_notif'
                  when n.note='before phone start' then 'before_phone' when n.note='possible already added' then 'possible_added'
                  when c>0 then 'two_same' when not auto_on then 'auto_off' when n.paisa>nlim then 'over_notif_limit' when apr and n.paisa>lim then 'over_limit' else 'notif_waiting' end;
          detail:='টাকা এসেছে '||to_char(n.notif_time at time zone 'Asia/Dhaka','HH12:MI AM, DD/MM')||' ('||(n.paisa/100)||' টাকা, নগদ নোটিফিকেশন)';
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
revoke all on all functions in schema pay_auto from public,anon,authenticated;
revoke all on function public.admin_pay_auto_pending() from public,anon; grant execute on function public.admin_pay_auto_pending() to authenticated;
