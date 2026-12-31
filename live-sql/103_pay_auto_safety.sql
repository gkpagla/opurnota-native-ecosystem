-- 103 No double credit: old-inbox SMS never auto-credit; hand-approved deposits use up their SMS. Run after 102.
create or replace function pay_auto.try_match(p_sms bigint) returns text
language plpgsql security definer set search_path='' as $$
declare s pay_auto.sms%rowtype; r public.cash_requests%rowtype; lim bigint; why text;
begin
  select * into s from pay_auto.sms where id=p_sms for update;
  if not found or s.status in('credited','used') then return 'skip'; end if;
  select * into r from public.cash_requests
   where kind='deposit' and trx_method=s.method and trx_id=s.trx_id for update;
  if not found then update pay_auto.sms set status='unmatched' where id=s.id; return 'unmatched'; end if;
  if r.status<>'pending' then
    update pay_auto.sms set status='used',request_id=r.id,note='request already processed' where id=s.id;
    return 'used';
  end if;
  why:=null;
  -- 103: an SMS older than the phone that read it (old inbox) never credits by itself
  if s.sms_time < (select d.created_at from pay_auto.devices d where d.id=s.device_id) then why:='before phone start';
  -- 103: same user already got the same amount added (e.g. by hand with a made-up reference) AFTER this SMS was sent
  elsif exists(select 1 from public.cash_requests a where a.user_id=r.user_id and a.kind='deposit' and a.status='approved'
                 and a.id<>r.id and a.paisa=s.paisa and a.reviewed_at>=s.sms_time and a.created_at>=s.sms_time-interval '6 hours'
                 and not exists(select 1 from pay_auto.sms x where x.request_id=a.id and x.status='credited')) then why:='possible already added';
  elsif s.sms_time < r.created_at - interval '6 hours' or s.sms_time > now()+interval '5 minutes' then why:='time mismatch';
  elsif s.paisa<>r.paisa then why:='amount mismatch';
  elsif s.balance_paisa is not null and (s.balance_paisa < s.paisa or (
      exists(select 1 from pay_auto.balances b where b.method=s.method and b.sms_time between s.sms_time-interval '14 days' and s.sms_time
             and not (b.balance_paisa=s.balance_paisa and b.sms_time=s.sms_time))
      and not exists(select 1 from pay_auto.balances b where b.method=s.method and b.balance_paisa=s.balance_paisa-s.paisa
             and b.sms_time between s.sms_time-interval '14 days' and s.sms_time+interval '1 minute'))) then why:='balance mismatch';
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


-- 103: a manual approval of a deposit (any reference, even a made-up one) uses up the one matching SMS so it can never credit again.
create or replace function pay_auto.on_manual_deposit() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  begin
    update pay_auto.sms set status='used',request_id=new.id,note='manual approval'
     where id=(select x.id from pay_auto.sms x where x.status in('new','unmatched','review','suspect') and x.method=new.method and x.paisa=new.paisa
               and x.sms_time between new.created_at-interval '6 hours' and coalesce(new.reviewed_at,now())+interval '10 minutes'
               order by abs(extract(epoch from x.sms_time-new.created_at)) limit 1);
  exception when others then null;   -- never block a manual approval
  end;
  return new;
end $$;
drop trigger if exists pay_auto_manual_deposit on public.cash_requests;
create trigger pay_auto_manual_deposit after update of status on public.cash_requests
  for each row when (old.status='pending' and new.status='approved' and new.kind='deposit' and coalesce(new.auto_state,'')<>'credited')
  execute function pay_auto.on_manual_deposit();
revoke all on all functions in schema pay_auto from public,anon,authenticated;
