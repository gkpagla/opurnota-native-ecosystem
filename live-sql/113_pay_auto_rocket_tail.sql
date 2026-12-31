-- 113 Rocket sender check: the SMS tail (A/C:***996) is the last 2 digits of the phone number + Rocket's check digit.
-- 11-digit number: its last 2 digits must equal the first 2 of the tail. 12-digit Rocket number (with check digit): all 3 must match.
create or replace function pay_auto.rocket_ok(f text,tail text) returns boolean language sql immutable set search_path='' as $$
  select case length(d) when 11 then right(d,2)=left(tail,2) when 12 then right(d,3)=tail else false end
  from (select regexp_replace(coalesce(f,''),'[^0-9]','','g') d) x $$;
revoke all on function pay_auto.rocket_ok(text,text) from public,anon,authenticated;
