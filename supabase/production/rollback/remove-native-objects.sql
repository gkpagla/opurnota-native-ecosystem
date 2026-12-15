-- MANUAL RECOVERY ONLY. Review with GK before running. Never runs during normal apply.
-- Requires the intact GK-approved backup_20261216 snapshot. Stops if protected objects disappear.
-- Restores pre-apply call bodies and effective live function grants, then removes only new native objects.
-- Does NOT restore data: blindly overwriting live tables would erase post-snapshot activity.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
DO $cleanup$
DECLARE r record; g record; role_name text; role_sql text; target text; drops text;
  allowed_names text[] := ARRAY['account_guard_otp_issue_service','account_guard_otp_verify','account_guard_precheck','account_guard_public_config','account_guard_record_device','account_guard_sms_config_service','account_guard_sms_test_result_service','admin_account_guard_flags','admin_account_guard_resolve','admin_account_guard_settings','admin_account_guard_update_settings','admin_agora_settings_checked','admin_audit_log','admin_booking_cancel','admin_booking_overview','admin_booking_review_no_show','admin_booking_technical_refund','admin_broadcast_cancel','admin_broadcast_claim','admin_broadcast_create','admin_broadcast_list','admin_broadcast_set_settings','admin_broadcast_settings','admin_cash_bonus_round_checked','admin_cash_requests_checked','admin_cash_set_bonus_tier_checked','admin_chat_lift_suspension','admin_chat_reports','admin_chat_review_report','admin_chat_set_settings','admin_chat_settings','admin_chat_summary','admin_chat_suspend','admin_chat_suspensions','admin_chat_violations','admin_finance_log_export','admin_finance_report','admin_finance_settlement','admin_finance_summary','admin_group_message_checked','admin_kyc_queue','admin_kyc_status','admin_payout_approve','admin_payout_mark_paid','admin_payout_reject','admin_payout_requests','admin_payout_set_settings','admin_payout_settings','admin_permissions','admin_record_audit','admin_registration_otp_set','admin_review_cash_checked','admin_review_kyc','admin_revoke_kyc','admin_safety_clear_review','admin_safety_conduct','admin_safety_ratings','admin_safety_reports','admin_safety_review_queue','admin_safety_review_report','admin_safety_set_rating_hidden','admin_safety_set_threshold','admin_safety_thresholds','admin_safety_void_conduct','admin_set_app_setting','admin_set_rate_checked','admin_set_staff_roles','admin_set_suspended_checked','admin_set_verified_checked','admin_sms_otp_status','admin_sms_provider_clear','admin_sms_provider_save','admin_staff_list','admin_wallet_credit','app_runtime_config','booking_book','booking_end','booking_extend','booking_heartbeat','booking_listeners','booking_my_bookings','booking_my_due','booking_rates','booking_remove_slot','booking_rules','booking_save_slot','booking_slots','booking_sweep','booking_tick','cash_incoming','cash_start_call','chat_close','chat_contacts','chat_knock','chat_mark_read','chat_messages','chat_my_blocks','chat_my_conversations','chat_report','chat_respond','chat_send','chat_set_message_block','chat_status','kyc_my_status','kyc_submit','native_admin_booking_cancel','native_admin_booking_overview','native_admin_booking_review_no_show','native_admin_booking_technical_refund','native_booking_book','native_booking_end','native_booking_extend','native_booking_heartbeat','native_booking_listeners','native_booking_my_bookings','native_booking_my_due','native_booking_rates','native_booking_remove_slot','native_booking_rules','native_booking_save_slot','native_booking_slots','native_booking_sweep','native_booking_tick','native_broadcast_claim_due','native_broadcast_finish','native_broadcast_register','native_broadcast_tokens','native_push_forget_tokens','native_push_register','native_push_unregister','payout_add_account','payout_cancel','payout_my_accounts','payout_my_requests','payout_my_summary','payout_remove_account','payout_request','safety_block_user','safety_can_interact','safety_listener_rating','safety_my_blocks','safety_my_call_blocks','safety_online_listeners_by_media','safety_rate_session','safety_rateable_sessions','safety_report_user','safety_set_call_block','safety_unblock_user','v3_accept_policy','v3_admin_configure_feature_flag','v3_admin_feature_flags','v3_admin_policies','v3_admin_policy_version','v3_admin_publish_policy','v3_admin_referral_preview','v3_admin_referrals','v3_admin_release_due_rewards','v3_admin_reverse_reward','v3_admin_review_task','v3_admin_reward_list','v3_admin_reward_settings','v3_admin_rewards','v3_admin_save_policy','v3_admin_save_task','v3_admin_set_category_active','v3_admin_set_feature_flag','v3_admin_set_listener_level','v3_admin_set_reward_settings','v3_admin_set_task_reward','v3_admin_settle_referral','v3_admin_task_queue','v3_admin_tasks','v3_appeal_task','v3_claim_referral','v3_consent_required','v3_current_policies','v3_feature_flags','v3_listener_tags','v3_listeners_on_break','v3_my_break','v3_my_categories','v3_my_referral_code','v3_my_rewards','v3_opportunity_tasks','v3_public_policy','v3_service_categories','v3_session_topic','v3_set_break','v3_set_my_categories','v3_set_session_topic','v3_start_task','v3_submit_task','v3_tag_report'];
  allowed_schemas text[] := ARRAY['admin_core','growth','safety','account_guard','booking','booking_private','payout','payout_private','chat','chat_private','native_push'];
BEGIN
  IF to_regclass('backup_20261216.original_functions') IS NULL OR
     (SELECT count(*) FROM backup_20261216.manifest WHERE source_schema='public' AND source_table IN ('profiles','cash_wallets','cash_ledger')) <> 3 THEN
    RAISE EXCEPTION 'Required recovery snapshot missing';
  END IF;

  -- Only the three explicitly authorized original function bodies may be replaced by this rollout.
  FOR r IN SELECT * FROM backup_20261216.original_functions
    WHERE (schema_name='public' AND function_name IN ('cash_start_call','cash_incoming'))
       OR (schema_name='support_private' AND function_name='presence_reachable')
  LOOP EXECUTE r.definition; END LOOP;

  -- A different changed live function must be investigated, not dropped through CASCADE.
  IF EXISTS (SELECT 1 FROM backup_20261216.original_functions f
      LEFT JOIN pg_proc p ON p.oid=f.object_oid
      WHERE p.oid IS NULL OR md5(pg_get_functiondef(p.oid)) <> f.definition_digest) THEN
    RAISE EXCEPTION 'Live function drift outside the reviewed restore; stop recovery';
  END IF;

  -- Remove only the two known rollout triggers, and only if absent before this rollout.
  FOR r IN SELECT * FROM (VALUES ('public','cash_offers','cash_offer_native_push'),
    ('auth','users','account_guard_before_user_insert')) AS t(schema_name,table_name,trigger_name)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM backup_20261216.original_triggers b
      WHERE b.schema_name=r.schema_name AND b.table_name=r.table_name AND b.trigger_name=r.trigger_name) THEN
      EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I.%I', r.trigger_name,r.schema_name,r.table_name);
    END IF;
  END LOOP;

  -- All listed signatures are qualified. An original live overload is NEVER selected.
  SELECT string_agg(format('%I.%I(%s)', n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)), ', ' ORDER BY p.oid)
    INTO drops FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.prokind='f' AND p.proname=ANY(allowed_names)
    AND NOT EXISTS (SELECT 1 FROM backup_20261216.original_functions b WHERE b.object_oid=p.oid);
  IF drops IS NOT NULL THEN EXECUTE 'DROP FUNCTION ' || drops || ' RESTRICT'; END IF;

  -- Snapshot schema and all original schemas are excluded. Final invariants guard against cascades.
  SELECT string_agg(format('%I',n.nspname), ', ' ORDER BY n.nspname) INTO drops
    FROM pg_namespace n WHERE n.nspname=ANY(allowed_schemas)
    AND NOT EXISTS (SELECT 1 FROM backup_20261216.original_schemas b WHERE b.schema_name=n.nspname);
  IF drops IS NOT NULL THEN EXECUTE 'DROP SCHEMA ' || drops || ' CASCADE'; END IF;

  IF EXISTS (SELECT 1 FROM backup_20261216.original_relations b LEFT JOIN pg_class c ON c.oid=b.object_oid WHERE c.oid IS NULL)
     OR EXISTS (SELECT 1 FROM backup_20261216.original_functions b LEFT JOIN pg_proc p ON p.oid=b.object_oid WHERE p.oid IS NULL)
     OR EXISTS (SELECT 1 FROM backup_20261216.original_triggers b LEFT JOIN pg_trigger t ON t.oid=b.object_oid WHERE t.oid IS NULL) THEN
    RAISE EXCEPTION 'Cleanup would remove an original live object; entire transaction aborted';
  END IF;

  -- Restore effective privileges touched by the native admin grant lock.
  FOR r IN SELECT * FROM backup_20261216.original_functions LOOP
    target := format('%I.%I(%s)',r.schema_name,r.function_name,r.identity_arguments);
    FOREACH role_name IN ARRAY ARRAY['PUBLIC','anon','authenticated','service_role'] LOOP
      role_sql := CASE WHEN role_name='PUBLIC' THEN 'PUBLIC' ELSE quote_ident(role_name) END;
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s',target,role_sql);
    END LOOP;
    FOR g IN SELECT * FROM aclexplode(r.privileges) LOOP
      role_name := CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(g.grantee)::text END;
      IF role_name=ANY(ARRAY['PUBLIC','anon','authenticated','service_role']) THEN
        role_sql := CASE WHEN role_name='PUBLIC' THEN 'PUBLIC' ELSE quote_ident(role_name) END;
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s%s',target,role_sql,
          CASE WHEN g.is_grantable THEN ' WITH GRANT OPTION' ELSE '' END);
      END IF;
    END LOOP;
  END LOOP;
END;
$cleanup$;
COMMIT;
