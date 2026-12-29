-- 81_web_guest_free_reset.sql — admin page "ওয়েব গেস্ট": give a web guest's free minute back for TODAY (one guest, or all of today's web guests),
-- so nobody has to paste SQL for it. Paste in the LIVE Supabase SQL Editor AFTER 79 (and 80). Safe to run twice. Rollback: 81_web_guest_free_reset_rollback.sql.
--  * Only accounts whose profile phone starts with "visitor-" (website guests). A registered user is never touched.
--  * Only today (Dhaka day). Nothing for a guest who is in a ringing/connected call right now (skipped, counted).
--  * Per guest: today's daily_free_usage row is deleted and the device row is set back to claimed=false / blocked=false (reason, "blocked by" cleared).
--    If the guest was blocked because another guest of the same phone used the minute, that other guest is released too, or the phone would be blocked again at once.
--  * Needs the admin permission users.manage (write), every use is written to the admin audit log (web_guest.free_reset). No billing function is changed.
begin;

create or replace function public.admin_web_guest_free_reset(p_user uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := admin_core.require('users.manage');
  today date := (now() at time zone 'Asia/Dhaka')::date;
  targets uuid[];
  freed uuid[];
  n int := 0;
  skipped int := 0;
begin
  if p_user is not null and not exists (select 1 from public.profiles where id = p_user and phone like 'visitor-%') then
    raise exception 'not_a_web_guest' using errcode = '22023';
  end if;

  -- who is asked: the one guest, or everyone of today who used / lost the free minute
  select coalesce(array_agg(distinct x.uid), '{}') into targets from (
    select dv.user_id as uid from webvisitor.devices dv join public.profiles p on p.id = dv.user_id
      where dv.day = today and p.phone like 'visitor-%' and (dv.claimed or dv.blocked) and (p_user is null or dv.user_id = p_user)
    union
    select u.user_id from public.daily_free_usage u join public.profiles p on p.id = u.user_id
      where u.usage_date = today and u.used_seconds > 0 and p.phone like 'visitor-%' and (p_user is null or u.user_id = p_user)
    union
    -- the guest who caused a block (same phone) must be released with the blocked one
    select dv.blocked_by from webvisitor.devices dv join public.profiles p on p.id = dv.blocked_by
      where dv.day = today and dv.blocked and dv.blocked_by is not null and p.phone like 'visitor-%' and (p_user is null or dv.user_id = p_user)
  ) x where x.uid is not null;

  -- never while that guest is in a call
  select coalesce(array_agg(t), '{}') into freed from unnest(targets) t
    where not exists (select 1 from public.cash_dispatches c where c.caller_id = t and c.state in ('ringing', 'connected'));
  skipped := coalesce(array_length(targets, 1), 0) - coalesce(array_length(freed, 1), 0);

  if coalesce(array_length(freed, 1), 0) > 0 then
    delete from public.daily_free_usage where usage_date = today and user_id = any(freed);
    get diagnostics n = row_count;
    update webvisitor.devices set claimed = false, claimed_at = null, blocked = false, block_reason = null, blocked_by = null
      where day = today and user_id = any(freed) and (claimed or blocked or block_reason is not null or blocked_by is not null);
  end if;

  perform admin_core.write_audit(actor, 'web_guest.free_reset', 'profile', coalesce(p_user::text, 'all'),
    case when p_user is null then 'Give back today''s free minute to all web guests' else 'Give back today''s free minute to one web guest' end,
    null, jsonb_build_object('guests', coalesce(array_length(freed, 1), 0), 'skipped_in_call', skipped, 'day', today), 'rpc');
  return jsonb_build_object('reset', coalesce(array_length(freed, 1), 0), 'skipped_in_call', skipped);
end;
$$;

revoke all on function public.admin_web_guest_free_reset(uuid) from public, anon;
grant execute on function public.admin_web_guest_free_reset(uuid) to authenticated;
commit;
