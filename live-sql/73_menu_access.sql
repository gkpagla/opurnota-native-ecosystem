-- 73: Per-menu admin access (Off / See only / See & edit), enforced on the server.
-- Run once in the live Supabase SQL editor. Safe to run twice. Rollback: 73_menu_access_rollback.sql.
--
-- How it works
--  * admin_core.menu_catalog   : the menus, their category and which old permissions each level implies.
--  * admin_core.menu_map       : which RPC belongs to which menu, and whether it changes data.
--  * An admin whose permission list holds "m.<menu>:view" / "m.<menu>:edit" tokens is checked per menu:
--    admin_core.require() looks at which RPC called it and allows it only if that menu is allowed.
--  * An admin with NO such token (the Owner, and any admin not yet set up) is checked exactly as before.
--  * The existing admin gets tokens that match what they can do today, so nothing widens or breaks.
--  * The old web page keeps working: it ignores the new tokens and still saves old-style permissions.

begin;

-- 1. Tables ------------------------------------------------------------------------------------
create table if not exists admin_core.menu_catalog (
  id text primary key,
  label text not null,
  category text not null,
  sort integer not null,
  has_edit boolean not null,
  legacy_read text[] not null,
  legacy_edit text[] not null,
  derive_view text[] not null,
  derive_edit text[] not null
);
create table if not exists admin_core.menu_map (
  fn text not null,
  menu text not null references admin_core.menu_catalog(id),
  is_write boolean not null,
  need_perm boolean not null default false,
  primary key (fn, menu)
);
alter table admin_core.menu_map add column if not exists need_perm boolean not null default false;
alter table admin_core.menu_catalog enable row level security;
alter table admin_core.menu_map enable row level security;
revoke all on admin_core.menu_catalog, admin_core.menu_map from public, anon, authenticated;

delete from admin_core.menu_map;
insert into admin_core.menu_catalog (id, label, category, sort, has_edit, legacy_read, legacy_edit, derive_view, derive_edit) values
  ('users','Users & Listeners','users',0,true,array['users.read']::text[],array['users.manage']::text[],array['users.read']::text[],array['users.manage']::text[]),
  ('safety','Reports & Safety','users',1,true,array['users.read']::text[],array['users.manage']::text[],array[]::text[],array['users.manage']::text[]),
  ('feedback','Call feedback','users',2,false,array['users.read']::text[],array[]::text[],array[]::text[],array[]::text[]),
  ('kyc','KYC','users',3,true,array['kyc.read']::text[],array['kyc.manage']::text[],array['kyc.read']::text[],array['kyc.manage']::text[]),
  ('support','Support chat','chat',4,true,array['support.manage']::text[],array['support.manage']::text[],array['support.manage']::text[],array['support.manage']::text[]),
  ('appchat','App chat','chat',5,true,array['users.read']::text[],array['notices.manage']::text[],array[]::text[],array['notices.manage']::text[]),
  ('chathistory','User Chat History','chat',6,false,array['users.manage']::text[],array[]::text[],array[]::text[],array[]::text[]),
  ('groupchat','Group chat','chat',7,true,array['settings.manage']::text[],array['settings.manage']::text[],array[]::text[],array['settings.manage']::text[]),
  ('account','Main Account & Reports','money',8,true,array['finance.read']::text[],array['finance.export']::text[],array['finance.read']::text[],array['finance.export']::text[]),
  ('wallet','Deposit Wallet','money',9,true,array['payouts.read']::text[],array['payouts.manage','wallet.adjust']::text[],array['payouts.read']::text[],array['payouts.manage','wallet.adjust']::text[]),
  ('apppayouts','App payouts','money',10,true,array['payouts.read']::text[],array['payouts.manage']::text[],array['payouts.read']::text[],array['payouts.manage']::text[]),
  ('refer','Refer system','money',11,true,array['rewards.read']::text[],array['rewards.manage']::text[],array['rewards.read']::text[],array['rewards.manage']::text[]),
  ('rates','Rates','app',12,true,array['rates.read']::text[],array['rates.manage']::text[],array['rates.read']::text[],array['rates.manage']::text[]),
  ('friendly','Full Friendly Session','app',13,true,array['rates.read']::text[],array['rates.manage']::text[],array['rates.read']::text[],array['rates.manage']::text[]),
  ('guestfree','Guest free mode','app',14,true,array['finance.read']::text[],array['rates.manage']::text[],array[]::text[],array['rates.manage']::text[]),
  ('bookings','Bookings','app',15,true,array['bookings.read']::text[],array['bookings.manage']::text[],array['bookings.read']::text[],array['bookings.manage']::text[]),
  ('broadcast','Broadcast','app',16,true,array['notices.manage']::text[],array['notices.manage']::text[],array['notices.manage']::text[],array['notices.manage']::text[]),
  ('notices','Notice board','app',17,true,array['notices.manage']::text[],array['notices.manage']::text[],array['notices.manage']::text[],array['notices.manage']::text[]),
  ('popups','App pop-up','app',18,true,array['notices.manage']::text[],array['notices.manage']::text[],array['notices.manage']::text[],array['notices.manage']::text[]),
  ('agora','Agora','system',19,true,array['settings.manage']::text[],array['settings.manage']::text[],array[]::text[],array['settings.manage']::text[]),
  ('otp','SMS OTP','system',20,true,array['settings.manage']::text[],array['settings.manage','flags.manage']::text[],array[]::text[],array['settings.manage','flags.manage']::text[]),
  ('recordings','Call recordings','system',21,true,array['settings.manage']::text[],array['settings.manage']::text[],array[]::text[],array['settings.manage']::text[]),
  ('maintenance','Maintenance','system',22,true,array['settings.manage']::text[],array['settings.manage']::text[],array[]::text[],array['settings.manage']::text[]),
  ('flags','Feature flags','system',23,true,array['flags.manage']::text[],array['flags.manage']::text[],array[]::text[],array['flags.manage']::text[]),
  ('policies','Terms & Policies','system',24,true,array['settings.manage']::text[],array['settings.manage']::text[],array[]::text[],array['settings.manage']::text[]),
  ('audit','Audit log','system',25,false,array['audit.read']::text[],array[]::text[],array['audit.read']::text[],array[]::text[])
on conflict (id) do update set label = excluded.label, category = excluded.category, sort = excluded.sort,
  has_edit = excluded.has_edit, legacy_read = excluded.legacy_read, legacy_edit = excluded.legacy_edit,
  derive_view = excluded.derive_view, derive_edit = excluded.derive_edit;
insert into admin_core.menu_map (fn, menu, is_write, need_perm) values
  ('admin_audit_log','audit',false,false),
  ('admin_apply_booking_technical_refund','bookings',true,false),
  ('admin_cancel_booking','bookings',true,false),
  ('admin_booking_report','bookings',false,false),
  ('admin_update_booking_settings','bookings',true,false),
  ('admin_account_adjustment_tag','account',true,false),
  ('admin_account_adjustments','account',false,false),
  ('admin_account_adjustments_summary','account',false,false),
  ('admin_account_balances','account',false,false),
  ('admin_account_categories','account',false,false),
  ('admin_account_check','account',false,false),
  ('admin_account_daily','account',false,false),
  ('admin_account_expense_list','account',false,false),
  ('admin_account_flow','account',false,false),
  ('admin_account_income_list','account',false,false),
  ('admin_account_monthly','account',false,false),
  ('admin_account_overview','account',false,false),
  ('admin_account_test_spend','account',false,false),
  ('admin_account_trend','account',false,false),
  ('admin_account_withdraw_paid','account',false,false),
  ('admin_account_withdraw_pending','account',false,false),
  ('admin_account_category_add','account',true,false),
  ('admin_account_daily_add','account',true,false),
  ('admin_account_daily_delete','account',true,false),
  ('admin_account_monthly_pay','account',true,false),
  ('admin_account_monthly_save','account',true,false),
  ('admin_account_monthly_unpay','account',true,false),
  ('admin_finance_log_export','account',true,false),
  ('admin_activity_report','account',false,false),
  ('admin_cash_summary','account',false,false),
  ('admin_cash_summary_range','account',false,false),
  ('admin_earnings_summary','account',false,false),
  ('admin_finance_report','account',false,false),
  ('admin_finance_settlement','account',false,false),
  ('admin_finance_summary','account',false,false),
  ('admin_group_ledger','account',false,false),
  ('admin_cash_bonus_tiers','account',false,false),
  ('admin_account_tag_credit','account',true,false),
  ('admin_guest_free_mode','guestfree',false,false),
  ('admin_set_guest_free_mode','guestfree',true,false),
  ('admin_schedule_guest_free_mode','guestfree',true,false),
  ('admin_account_closed','users',false,false),
  ('admin_account_closed','safety',false,false),
  ('admin_account_guard_flags','users',false,false),
  ('admin_account_guard_flags','safety',false,false),
  ('admin_account_guard_settings','users',false,false),
  ('admin_account_guard_settings','safety',false,false),
  ('admin_account_guard_resolve','users',true,false),
  ('admin_account_guard_resolve','safety',true,false),
  ('admin_account_guard_update_settings','users',true,false),
  ('admin_account_guard_update_settings','safety',true,false),
  ('admin_registration_otp_set','otp',true,false),
  ('admin_registration_otp_set','flags',true,false),
  ('admin_sms_otp_status','otp',false,false),
  ('admin_sms_provider_clear','otp',true,false),
  ('admin_sms_provider_save','otp',true,false),
  ('admin_review_kyc','kyc',true,false),
  ('admin_revoke_kyc','kyc',true,false),
  ('admin_kyc_queue','kyc',false,false),
  ('admin_kyc_status','kyc',false,false),
  ('admin_app_popups','popups',false,false),
  ('admin_save_app_popup','popups',true,false),
  ('admin_broadcast_cancel','broadcast',true,false),
  ('admin_broadcast_claim','broadcast',true,false),
  ('admin_broadcast_create','broadcast',true,false),
  ('admin_broadcast_list','broadcast',false,false),
  ('admin_broadcast_settings','broadcast',false,false),
  ('admin_group_message','broadcast',true,false),
  ('admin_group_message','appchat',true,false),
  ('admin_group_message_checked','broadcast',true,false),
  ('admin_group_message_checked','appchat',true,false),
  ('admin_live_message_checked','broadcast',true,false),
  ('admin_live_message_checked','appchat',true,false),
  ('admin_payout_approve','wallet',true,false),
  ('admin_payout_approve','apppayouts',true,false),
  ('admin_payout_mark_paid','wallet',true,false),
  ('admin_payout_mark_paid','apppayouts',true,false),
  ('admin_payout_reject','wallet',true,false),
  ('admin_payout_reject','apppayouts',true,false),
  ('admin_payout_set_settings','wallet',true,false),
  ('admin_payout_set_settings','apppayouts',true,false),
  ('admin_payout_queue','wallet',false,false),
  ('admin_payout_queue','apppayouts',false,false),
  ('admin_payout_requests','wallet',false,false),
  ('admin_payout_requests','apppayouts',false,false),
  ('admin_payout_settings','wallet',false,false),
  ('admin_payout_settings','apppayouts',false,false),
  ('admin_wallet_withdrawals_by_status','wallet',false,false),
  ('admin_wallet_withdrawals_by_status','apppayouts',false,false),
  ('admin_review_cash','wallet',true,false),
  ('admin_review_cash_checked','wallet',true,false),
  ('admin_cash_requests','wallet',false,false),
  ('admin_cash_requests_checked','wallet',false,false),
  ('admin_adjust_cash','wallet',true,false),
  ('admin_cash_bonus_round','wallet',true,false),
  ('admin_cash_bonus_round_checked','wallet',true,false),
  ('admin_wallet_credit','wallet',true,false),
  ('admin_wallet_debit','wallet',true,false),
  ('admin_send_temporary_payment_message','wallet',true,false),
  ('admin_send_temporary_payment_message','support',true,false),
  ('admin_cash_set_bonus_tier','rates',true,false),
  ('admin_cash_set_bonus_tier_checked','rates',true,false),
  ('admin_set_cash_rate','rates',true,false),
  ('admin_set_listener_rate','rates',true,false),
  ('admin_set_rate_checked','rates',true,false),
  ('admin_chat_gift_get','rates',false,false),
  ('admin_chat_gift_get','appchat',false,false),
  ('admin_chat_settings','rates',false,false),
  ('admin_chat_settings','appchat',false,false),
  ('admin_chat_gift_set','rates',true,false),
  ('admin_chat_set_settings','rates',true,false),
  ('admin_fs_direct_list','friendly',false,false),
  ('admin_fs_direct_status','friendly',false,false),
  ('admin_fs_history','friendly',false,false),
  ('admin_fs_overview','friendly',false,false),
  ('admin_fs_search_guests','friendly',false,false),
  ('admin_fs_save_session','friendly',true,false),
  ('admin_fs_save_terms','friendly',true,false),
  ('admin_fs_set_all','friendly',true,false),
  ('admin_fs_set_direct','friendly',true,false),
  ('admin_fs_set_listener','friendly',true,false),
  ('admin_refer_reverse','refer',true,false),
  ('admin_refer_set','refer',true,false),
  ('admin_refer_settings','refer',true,false),
  ('admin_referral_tree_accrue','refer',true,false),
  ('admin_referral_tree_review','refer',true,false),
  ('admin_referral_tree_settings','refer',true,false),
  ('admin_refer_bonuses','refer',false,false),
  ('admin_refer_links','refer',false,false),
  ('admin_refer_overview','refer',false,false),
  ('admin_referral_tree_report','refer',false,false),
  ('admin_agora_accounts','agora',false,false),
  ('admin_agora_activate','agora',true,false),
  ('admin_agora_set_label','agora',true,false),
  ('admin_agora_settings','agora',true,false),
  ('admin_agora_settings_checked','agora',true,false),
  ('admin_call_recording_download','recordings',true,false),
  ('admin_call_recording_profiles','recordings',false,false),
  ('admin_call_recording_settings','recordings',false,false),
  ('admin_call_recordings_checked','recordings',false,false),
  ('admin_recording_retention','recordings',false,false),
  ('admin_set_call_recording_settings','recordings',true,false),
  ('admin_set_app_setting','maintenance',true,false),
  ('admin_set_support_telegram','maintenance',true,false),
  ('admin_set_support_whatsapp','maintenance',true,false),
  ('admin_support_telegram_get','maintenance',false,false),
  ('admin_support_whatsapp_get','maintenance',false,false),
  ('admin_screen_share_enabled','maintenance',false,false),
  ('admin_screen_share_enabled','support',false,false),
  ('admin_story_enabled','groupchat',false,false),
  ('admin_story_guest_enabled','groupchat',false,false),
  ('admin_story_limit','groupchat',false,false),
  ('admin_screen_share_end','support',true,false),
  ('admin_screen_share_request','support',true,false),
  ('admin_screen_share_status','support',true,false),
  ('admin_call_request','support',true,false),
  ('screen_share_context','users',true,false),
  ('admin_call_chat_history','support',false,false),
  ('admin_app_thread','support',false,false),
  ('admin_support_inbox','support',false,false),
  ('admin_support_resolve','support',true,false),
  ('admin_remove_own_support_message','support',true,false),
  ('admin_user_chat_history','chathistory',false,false),
  ('admin_chat_reports','safety',false,false),
  ('admin_chat_reports','appchat',false,false),
  ('admin_chat_summary','safety',false,false),
  ('admin_chat_summary','appchat',false,false),
  ('admin_chat_suspensions','safety',false,false),
  ('admin_chat_suspensions','appchat',false,false),
  ('admin_chat_violations','safety',false,false),
  ('admin_chat_violations','appchat',false,false),
  ('admin_chat_lift_suspension','safety',true,false),
  ('admin_chat_report_action','safety',true,false),
  ('admin_chat_review_report','safety',true,false),
  ('admin_chat_suspend','safety',true,false),
  ('admin_report_action','safety',true,false),
  ('admin_safety_clear_review','safety',true,false),
  ('admin_safety_review_report','safety',true,false),
  ('admin_safety_set_rating_hidden','safety',true,false),
  ('admin_safety_set_threshold','safety',true,false),
  ('admin_safety_void_conduct','safety',true,false),
  ('admin_safety_conduct','safety',false,false),
  ('admin_safety_ratings','safety',false,false),
  ('admin_safety_reports','safety',false,false),
  ('admin_safety_review_queue','safety',false,false),
  ('admin_safety_thresholds','safety',false,false),
  ('admin_lift_separation_checked','users',true,false),
  ('admin_remove_block_checked','users',true,false),
  ('admin_separate_users_checked','users',true,false),
  ('admin_separations_checked','users',true,false),
  ('admin_set_account_closed','users',true,false),
  ('admin_set_account_suspended','users',true,false),
  ('admin_set_suspended_checked','users',true,false),
  ('admin_set_user_blocked','users',true,false),
  ('admin_set_user_verified','users',true,false),
  ('admin_set_verified_checked','users',true,false),
  ('admin_user_blocks_checked','users',true,false),
  ('admin_list_users','users',false,false),
  ('admin_live_monitoring','users',false,false),
  ('admin_session_history','users',false,false),
  ('admin_staff_list','users',false,false),
  ('admin_user_activity','users',false,false),
  ('listener_money_history','users',false,false),
  ('listener_money_summary','users',false,false),
  ('admin_user_profile','users',false,false),
  ('admin_user_profile','support',false,false),
  ('admin_call_feedback','feedback',false,false),
  ('v3_admin_feature_flags','flags',false,false),
  ('v3_admin_configure_feature_flag','flags',true,false),
  ('v3_admin_set_feature_flag','flags',true,false),
  ('v3_admin_policies','policies',false,false),
  ('v3_admin_policy_version','policies',false,false),
  ('v3_admin_publish_policy','policies',true,false),
  ('v3_admin_save_policy','policies',true,false),
  ('v3_admin_set_category_active','policies',true,false),
  ('v3_admin_referral_preview','refer',false,false),
  ('v3_admin_referrals','refer',false,false),
  ('v3_admin_release_due_rewards','refer',true,false),
  ('v3_admin_reverse_reward','refer',true,false),
  ('v3_admin_review_task','refer',true,false),
  ('v3_admin_reward_list','refer',false,false),
  ('v3_admin_reward_settings','refer',false,false),
  ('v3_admin_rewards','refer',false,false),
  ('v3_admin_save_task','refer',true,false),
  ('v3_admin_set_reward_settings','refer',true,false),
  ('v3_admin_set_task_reward','refer',true,false),
  ('v3_admin_settle_referral','refer',true,false),
  ('v3_admin_task_queue','refer',false,false),
  ('v3_admin_tasks','refer',false,false),
  ('v3_admin_set_listener_level','users',true,false),
  ('native_admin_booking_cancel','bookings',true,false),
  ('native_admin_booking_overview','bookings',false,false),
  ('native_admin_booking_review_no_show','bookings',true,false),
  ('native_admin_booking_technical_refund','bookings',true,false),
  ('native_booking_sweep','bookings',true,false),
  ('admin_broadcast_set_settings','broadcast',true,true)
on conflict (fn, menu) do update set is_write = excluded.is_write, need_perm = excluded.need_perm;

-- 2. Helpers -----------------------------------------------------------------------------------
create or replace function admin_core.caller_fn(p_ctx text) returns text
language sql immutable set search_path = '' as $fn$
  -- Frame 1 is admin_core.require itself. Helper frames named require_admin (growth / booking_private) are skipped;
  -- the first other PL/pgSQL frame is the RPC that was called.
  select s.m[1] from (
    select m, row_number() over () as rn
    from regexp_matches(p_ctx, 'PL/pgSQL function (?:[A-Za-z0-9_]+\.)?([A-Za-z0-9_]+)\(', 'g') as m
  ) s where s.rn >= 2 and s.m[1] <> 'require_admin'
  order by s.rn limit 1
$fn$;

-- null = menu rules do not apply (use the old check); true / false = menu rules decided.
-- An admin with menu tokens is REFUSED by any RPC that has no menu row, except the short list below.
create or replace function admin_core.menu_allows(p_caller text, p_perms text[], p_perm text) returns boolean
language sql stable security definer set search_path = '' as $fn$
  select case
    when not exists (select 1 from unnest(p_perms) x where x like 'm.%') then null
    when p_caller = any (array['admin_record_audit']) then null
    when p_caller is null or not exists (select 1 from admin_core.menu_map where fn = p_caller) then false
    else exists (
      select 1 from admin_core.menu_map m
      where m.fn = p_caller
        and (('m.' || m.menu || ':edit') = any(p_perms)
             or (not m.is_write and ('m.' || m.menu || ':view') = any(p_perms)))
        and (not m.need_perm or p_perm = any(p_perms))
    )
  end
$fn$;

create or replace function admin_core.require(p_permission text)
returns uuid language plpgsql stable security definer set search_path = '' as $fn$
declare
  v_perms text[];
  v_ctx text;
  v_ok boolean;
begin
  if public.is_admin() is distinct from true then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  v_perms := public.admin_permissions();
  if p_permission <> 'staff.manage' then
    get diagnostics v_ctx = pg_context;
    v_ok := admin_core.menu_allows(admin_core.caller_fn(v_ctx), v_perms, p_permission);
    if v_ok is true then return auth.uid(); end if;
    if v_ok is false then
      raise exception 'Permission % required', p_permission using errcode = '42501';
    end if;
  end if;
  if not (p_permission = any(v_perms)) then
    raise exception 'Permission % required', p_permission using errcode = '42501';
  end if;
  return auth.uid();
end;
$fn$;

-- For functions that read and write in one call (get-or-set): the write part needs "See & edit" on that menu.
create or replace function admin_core.require_edit(p_permission text, p_menu text)
returns uuid language plpgsql stable security definer set search_path = '' as $fn$
declare v_perms text[];
begin
  if public.is_admin() is distinct from true then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  v_perms := public.admin_permissions();
  if exists (select 1 from unnest(v_perms) x where x like 'm.%') then
    if not (('m.' || p_menu || ':edit') = any(v_perms)) then
      raise exception 'Permission % required', p_permission using errcode = '42501';
    end if;
  elsif not (p_permission = any(v_perms)) then
    raise exception 'Permission % required', p_permission using errcode = '42501';
  end if;
  return auth.uid();
end;
$fn$;

-- Used by table policies so a "See only" admin cannot change data straight through the table.
create or replace function public.admin_menu_edit(p_menu text) returns boolean
language sql stable security definer set search_path = '' as $fn$
  select case
    when not exists (select 1 from unnest(public.admin_permissions()) x where x like 'm.%') then true
    else ('m.' || p_menu || ':edit') = any(public.admin_permissions())
  end
$fn$;
revoke all on function admin_core.caller_fn(text), admin_core.menu_allows(text, text[], text), admin_core.require_edit(text, text) from public, anon, authenticated;
grant execute on function public.admin_menu_edit(text) to authenticated;

-- 3. Get-or-set functions: reading needs "See only", changing needs "See & edit" ------------------
create or replace function public.admin_story_enabled(p_enabled boolean default null)
returns boolean language plpgsql security definer set search_path = '' as $fn$
declare actor uuid := admin_core.require('settings.manage');
begin
  if p_enabled is not null then
    actor := admin_core.require_edit('settings.manage', 'groupchat');
    update chat.story_settings set enabled=p_enabled where id;
    perform admin_core.write_audit(actor,'story.enabled','story','settings','Group chat on/off',
      '{}'::jsonb,jsonb_build_object('enabled',p_enabled),'rpc');
  end if;
  return (select enabled from chat.story_settings);
end;
$fn$;

create or replace function public.admin_story_guest_enabled(p_enabled boolean default null)
returns boolean language plpgsql security definer set search_path = '' as $fn$
declare actor uuid := admin_core.require('settings.manage');
begin
  if p_enabled is not null then
    actor := admin_core.require_edit('settings.manage', 'groupchat');
    update chat.story_settings set guest_enabled=p_enabled where id;
    perform admin_core.write_audit(actor,'story.guest_enabled','story','settings','Guest group chat on/off',
      '{}'::jsonb,jsonb_build_object('guest_enabled',p_enabled),'rpc');
  end if;
  return (select guest_enabled from chat.story_settings);
end;
$fn$;

create or replace function public.admin_story_limit(p_limit integer default null)
returns integer language plpgsql security definer set search_path = '' as $fn$
declare actor uuid := admin_core.require('settings.manage');
begin
  if p_limit is not null then
    actor := admin_core.require_edit('settings.manage', 'groupchat');
    update chat.story_settings set daily_limit=p_limit where id;
    perform admin_core.write_audit(actor,'story.limit','story','settings','Daily free messages',
      '{}'::jsonb,jsonb_build_object('limit',p_limit),'rpc');
  end if;
  return (select daily_limit from chat.story_settings);
end;
$fn$;

create or replace function public.admin_recording_retention(p_hours integer default null)
returns integer language plpgsql security definer set search_path = '' as $fn$
declare actor uuid := admin_core.require('settings.manage');
begin
  if p_hours is not null then
    actor := admin_core.require_edit('settings.manage', 'recordings');
    if p_hours < 1 then raise exception 'Enter a positive number of hours'; end if;
    update call_rec.settings set retention_hours = p_hours, updated_at = now(), updated_by = actor where id;
  end if;
  return (select retention_hours from call_rec.settings where id);
end;
$fn$;

create or replace function public.admin_screen_share_enabled(p_enabled boolean default null)
returns boolean language plpgsql security definer set search_path = '' as $fn$
declare actor uuid; cur boolean;
begin
  if p_enabled is null then
    begin
      actor := admin_core.require('support.manage');
    exception when others then
      actor := admin_core.require('settings.manage');
    end;
  else
    actor := admin_core.require_edit('settings.manage', 'maintenance');
  end if;
  select enabled into cur from growth.feature_flags where key = 'support.screen_share';
  if cur is null then raise exception 'unknown_flag' using errcode = '22023'; end if;
  if p_enabled is not null and p_enabled is distinct from cur then
    update growth.feature_flags set enabled = p_enabled, updated_by = actor, updated_at = now() where key = 'support.screen_share';
    perform admin_core.write_audit(actor, 'screen_share.switch', 'setting', 'support.screen_share', 'Screen share on/off',
      jsonb_build_object('enabled', cur), jsonb_build_object('enabled', p_enabled), 'rpc');
    cur := p_enabled;
  end if;
  return cur;
end $fn$;

-- 3b. Functions that check admin_can() directly: "See only" must not send or change -----------------
create or replace function public.admin_menu_view(p_menu text) returns boolean
language sql stable security definer set search_path = '' as $fn$
  select case
    when not exists (select 1 from unnest(public.admin_permissions()) x where x like 'm.%') then true
    else ('m.' || p_menu || ':view') = any(public.admin_permissions())
      or ('m.' || p_menu || ':edit') = any(public.admin_permissions())
  end
$fn$;
grant execute on function public.admin_menu_view(text) to authenticated;

do $do$
declare r record; d text; n text;
begin
  for r in select * from (values
    ('public.send_support_message(uuid,text,text)', 'NOT public.admin_can(''support.manage'')',
       'NOT (public.admin_can(''support.manage'') AND public.admin_menu_edit(''support''))'),
    ('public.send_support_photo(uuid,text)', 'not public.admin_can(''support.manage'')',
       'not (public.admin_can(''support.manage'') and public.admin_menu_edit(''support''))'),
    ('public.process_due_bookings(integer)', 'admin_can(''bookings.manage'')',
       '(admin_can(''bookings.manage'') AND public.admin_menu_edit(''bookings''))'),
    ('public.recover_booking_dues(integer)', 'admin_can(''bookings.manage'')',
       '(admin_can(''bookings.manage'') AND public.admin_menu_edit(''bookings''))'),
    ('public.set_booking_slot_enabled(uuid,boolean)', 'ELSIF admin_can(''bookings.manage'')',
       'ELSIF (admin_can(''bookings.manage'') AND public.admin_menu_edit(''bookings''))')
  ) as t(fn, old_s, new_s) loop
    d := pg_get_functiondef(r.fn::regprocedure);
    if position(r.new_s in d) > 0 then continue; end if;   -- already patched (run twice)
    if position(r.old_s in d) = 0 then raise exception 'Could not patch %: expected text not found', r.fn; end if;
    n := replace(d, r.old_s, r.new_s);
    execute n;
  end loop;
end
$do$;

-- Table reads/writes that would otherwise follow the old permission (public tables)
alter policy admin_read_reports on public.reports
  using (( select admin_can('users.read'::text) ) and public.admin_menu_view('safety'));
alter policy call_ratings_admin_read on public.call_ratings
  using (( select admin_can('users.read'::text) ) and (public.admin_menu_view('safety') or public.admin_menu_view('feedback')));

-- Storage policies (owned by the storage admin role): applied when this editor is allowed to, otherwise a notice says so.
do $do$
begin
  begin
    execute $p$alter policy account_bills_write on storage.objects with check (
      (bucket_id = 'account-bills'::text) and admin_can('finance.export'::text) and public.admin_menu_edit('account')
      and (name ~ '^daily/[0-9a-f-]{36}\.(jpg|png|webp)$'::text))$p$;
    execute $p$alter policy support_photos_insert on storage.objects with check (
      (bucket_id = 'support-photos'::text) and ((((storage.foldername(name))[1] = (( select auth.uid() as uid))::text)
        and ( select support_photo_upload_ok(( select auth.uid() as uid)) as support_photo_upload_ok))
        or (( select admin_can('support.manage'::text) as admin_can) and public.admin_menu_edit('support'))))$p$;
  exception when others then
    raise notice 'Storage upload policies were NOT changed (%). A See only admin can still upload a file, but cannot send it or save it.', sqlerrm;
  end;
end
$do$;

-- 4. Saving access (Owner only). Menu levels in, matching old permissions worked out here ---------
create or replace function public.admin_set_staff_access(p_user uuid, p_permissions text[], p_reason text)
returns void language plpgsql security definer set search_path = '' as $fn$
declare actor uuid := admin_core.require('staff.manage'); old_p text[]; v_tokens text[]; v_final text[];
begin
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Reason required' using errcode = '22023'; end if;
  if p_user = actor then raise exception 'You cannot change your own access' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_user and role = 'admin') then
    raise exception 'Admin account not found' using errcode = '22023'; end if;
  v_tokens := array(select distinct x from unnest(p_permissions) x where x like 'm.%');
  if cardinality(v_tokens) > 0 then
    if exists (select 1 from unnest(v_tokens) t where not exists (
         select 1 from admin_core.menu_catalog c
         where t = 'm.' || c.id || ':view' or (c.has_edit and t = 'm.' || c.id || ':edit'))) then
      raise exception 'Unknown permission' using errcode = '22023'; end if;
    v_final := array(select distinct x from (
      select t as x from unnest(v_tokens) t
      union select regexp_replace(t, ':edit$', ':view') from unnest(v_tokens) t where t like '%:edit'
      union select unnest(c.derive_view) from admin_core.menu_catalog c
        where ('m.' || c.id || ':view') = any(v_tokens) or ('m.' || c.id || ':edit') = any(v_tokens)
      union select unnest(c.derive_edit) from admin_core.menu_catalog c where ('m.' || c.id || ':edit') = any(v_tokens)
    ) s);
  else
    if exists (select 1 from unnest(p_permissions) x
               where x <> all (admin_core.role_permissions('owner')) or x = 'staff.manage') then
      raise exception 'Unknown permission' using errcode = '22023'; end if;
    v_final := p_permissions;
  end if;
  select permissions into old_p from admin_core.staff_access where user_id = p_user for update;
  insert into admin_core.staff_roles(user_id, roles, updated_by) values (p_user, array['viewer'], actor)
    on conflict (user_id) do update set roles = array['viewer'], updated_by = actor, updated_at = now();
  insert into admin_core.staff_access(user_id, permissions, updated_by) values (p_user, v_final, actor)
    on conflict (user_id) do update set permissions = excluded.permissions, updated_by = actor, updated_at = now();
  if not ('support.manage' = any(v_final)) then
    delete from support_private.admin_push_subscriptions where admin_id = p_user;
  end if;
  perform admin_core.write_audit(actor, 'staff.access_set', 'admin', p_user::text, p_reason,
    to_jsonb(old_p), to_jsonb(v_final), 'rpc');
end $fn$;

-- 5. Direct table writes: a "See only" admin must not change data through the table either ---------
alter policy group_announcements_publish on public.group_announcements
  with check (( select admin_can('notices.manage'::text) ) and public.admin_menu_edit('notices'));
alter policy profiles_update_admin on public.profiles
  using (admin_can('users.manage'::text) and public.admin_menu_edit('users'))
  with check (admin_can('users.manage'::text) and public.admin_menu_edit('users'));
alter policy topup_messages_insert_parties on public.topup_messages
  with check ((auth.uid() = sender_id) and exists (
    select 1 from public.topup_requests t
    where t.id = topup_messages.topup_id and t.status = 'pending'
      and (t.user_id = auth.uid() or (admin_can('payouts.manage'::text) and public.admin_menu_edit('wallet')))));

-- 6. Existing admin(s): add tokens that match today's permissions (nothing widens, nothing is removed) --
update admin_core.staff_access a
set permissions = array(select distinct x from unnest(a.permissions || coalesce((
      select array_agg(t) from (
        select 'm.' || c.id || ':view' as t from admin_core.menu_catalog c
          where cardinality(c.legacy_read) > 0 and c.legacy_read <@ a.permissions
        union select 'm.' || c.id || ':view' from admin_core.menu_catalog c
          where c.has_edit and cardinality(c.legacy_edit) > 0 and c.legacy_edit <@ a.permissions
        union select 'm.' || c.id || ':edit' from admin_core.menu_catalog c
          where c.has_edit and cardinality(c.legacy_edit) > 0 and c.legacy_edit <@ a.permissions
      ) q), array[]::text[])) x)
where cardinality(a.permissions) > 0
  and not exists (select 1 from unnest(a.permissions) p where p like 'm.%');

commit;
