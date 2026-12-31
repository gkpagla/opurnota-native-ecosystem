-- 106 balance gap rule (spent money lowers balance), ID checks (phone number / wrong shape refused). Run after 105.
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
        update public.cash_requests set auto_state='id_mismatch' where id=other; return 'suspect'; end if;
    end if;
    update pay_auto.sms set status='unmatched' where id=s.id; return 'unmatched';
  end if;
  if r.status<>'pending' then
    update pay_auto.sms set status='used',request_id=r.id,note='request already processed' where id=s.id;
    return 'used';
  end if;
  why:=null;
  if s.sms_time < (select d.created_at from pay_auto.devices d where d.id=s.device_id) then why:='before phone start';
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

create or replace function public.pay_submit_trx(p_request uuid,p_method text,p_trx text,p_from text) returns text
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); t text:=pay_auto.canon(p_trx); num text:=pay_auto.num(p_from); r public.cash_requests%rowtype; sid bigint; res text; nid bigint;
begin
  if actor is null then raise exception 'login required' using errcode='42501'; end if;
  if p_method not in('bkash','nagad','rocket') or t !~ '^[A-Z0-9]{6,20}$' then return 'invalid'; end if;
  -- a phone number, or an ID that does not fit the chosen method, is refused (not counted as an attempt)
  if pay_auto.num(p_trx) ~ '^01[0-9]{9}$' or t ~ '^[0-9]{11}$' then return 'bad_id'; end if;
  if p_method='rocket' and t !~ '^[0-9]{6,20}$' then return 'bad_id'; end if;
  if p_method in('bkash','nagad') and t ~ '^[0-9]+$' then return 'bad_id'; end if;
  if p_method='nagad' and num !~ '^01[0-9]{9}$' then return 'need_number'; end if;
  if (select count(*) from pay_auto.attempts where user_id=actor and at>now()-interval '10 minutes')>=5
     or (select count(*) from pay_auto.attempts where user_id=actor and at>now()-interval '24 hours')>=15 then return 'locked'; end if;
  insert into pay_auto.attempts(user_id) values(actor);
  select * into r from public.cash_requests where id=p_request and user_id=actor and kind='deposit' for update;
  if not found or r.status<>'pending' then return 'invalid'; end if;
  if exists(select 1 from public.cash_requests where trx_method=p_method and trx_id=t and id<>r.id) then return 'used'; end if;
  update public.cash_requests set trx_method=p_method,trx_id=t,trx_at=now(),auto_state='waiting',from_number=case when p_method='nagad' then num end where id=r.id;
  select id into sid from pay_auto.sms where method=p_method and trx_id=t;
  if sid is not null then res:=pay_auto.try_match(sid); if res='credited' then return 'credited'; end if; end if;
  if p_method='nagad' then
    for nid in select n.id from pay_auto.notifs n where n.method='nagad' and n.from_number=num and n.paisa=r.paisa and n.status in('new','review','suspect')
               order by n.notif_time desc limit 3 loop
      if pay_auto.try_match_notif(nid)='credited' then return 'credited'; end if;
    end loop;
  end if;
  return 'waiting';
end $$;
revoke all on function public.pay_submit_trx(uuid,text,text,text) from public,anon;
grant execute on function public.pay_submit_trx(uuid,text,text,text) to authenticated;

-- old app versions (3 arguments): same checks, Nagad needs the new app/web page
create or replace function public.pay_submit_trx(p_request uuid,p_method text,p_trx text) returns text
language plpgsql security definer set search_path='' as $$
begin
  if p_method='nagad' then return 'invalid'; end if;
  return public.pay_submit_trx(p_request,p_method,p_trx,null);
end $$;
revoke all on function public.pay_submit_trx(uuid,text,text) from public,anon;
grant execute on function public.pay_submit_trx(uuid,text,text) to authenticated;
revoke all on all functions in schema pay_auto from public,anon,authenticated;
