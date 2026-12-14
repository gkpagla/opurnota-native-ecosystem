-- Opurnota V3: enforce admin RBAC permissions in every V3 admin RPC (security review HIGH-1, PR 21).
-- Before: V3 admin RPCs only checked public.is_admin() (MFA admin). Now each calls
-- growth.require_admin('<permission>'), which uses admin_core.require() when the admin foundation is
-- installed (viewer/support staff can no longer release rewards or change flags), and falls back to the
-- MFA admin check without it. Bodies are unchanged apart from that one call.
-- Permissions: flags.manage, settings.manage, users.manage, rewards.read, rewards.manage
-- (rewards.* come from 20261214010000_admin_rewards_permissions.sql). SANDBOX ONLY until GK approves.

BEGIN;

CREATE FUNCTION growth.require_admin(p_permission text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.require_admin();  -- non-admins keep the old 'admin_required' error
BEGIN
  IF to_regprocedure('admin_core.require(text)') IS NOT NULL THEN
    EXECUTE 'SELECT admin_core.require($1)' INTO uid USING p_permission;
  END IF;
  RETURN uid;
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_configure_feature_flag(p_key text, p_enabled boolean, p_rollout_percent integer,
  p_allowed_roles text[], p_min_app_version text, p_kill_switch boolean, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin('flags.manage'); why text := growth.require_reason(p_reason); f growth.feature_flags; n growth.feature_flags;
BEGIN
  SELECT * INTO f FROM growth.feature_flags WHERE key = p_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_flag' USING ERRCODE = '22023'; END IF;
  IF COALESCE(p_enabled, f.enabled) AND f.locked_off THEN RAISE EXCEPTION 'flag_locked_off' USING ERRCODE = '42501'; END IF;
  UPDATE growth.feature_flags SET enabled = COALESCE(p_enabled, enabled), rollout_percent = COALESCE(p_rollout_percent, rollout_percent),
         allowed_roles = COALESCE(p_allowed_roles, allowed_roles), min_app_version = COALESCE(p_min_app_version, min_app_version),
         kill_switch = COALESCE(p_kill_switch, kill_switch), updated_by = admin_id, updated_at = now()
   WHERE key = p_key RETURNING * INTO n;
  PERFORM growth.audit(admin_id, 'feature_flag.configure', p_key, why, jsonb_build_object(
    'from', jsonb_build_object('enabled', f.enabled, 'rollout_percent', f.rollout_percent, 'allowed_roles', f.allowed_roles, 'min_app_version', f.min_app_version, 'kill_switch', f.kill_switch),
    'to',   jsonb_build_object('enabled', n.enabled, 'rollout_percent', n.rollout_percent, 'allowed_roles', n.allowed_roles, 'min_app_version', n.min_app_version, 'kill_switch', n.kill_switch)));
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_feature_flags()
RETURNS TABLE(key text, enabled boolean, rollout_percent integer, allowed_roles text[], min_app_version text, kill_switch boolean,
              description text, locked_off boolean, updated_by uuid, updated_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM growth.require_admin('flags.manage');
  RETURN QUERY SELECT f.key, f.enabled, f.rollout_percent, f.allowed_roles, f.min_app_version, f.kill_switch,
                      f.description, f.locked_off, f.updated_by, f.updated_at FROM growth.feature_flags f ORDER BY f.key;
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_publish_policy(p_doc text, p_version integer, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin('settings.manage'); why text := growth.require_reason(p_reason);
BEGIN
  UPDATE growth.policy_documents SET published_at = now() WHERE doc = p_doc AND version = p_version AND published_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_a_draft' USING ERRCODE = '22023'; END IF;
  PERFORM growth.audit(admin_id, 'policy.publish', p_doc || ':' || p_version, why, '{}'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_referral_preview(p_referred uuid)
RETURNS TABLE(window_end timestamptz, usage_paisa bigint, listener_paisa bigint, expense_paisa bigint, refund_paisa bigint,
              contribution_paisa bigint, reward_paisa bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM growth.require_admin('rewards.read');
  RETURN QUERY SELECT * FROM growth.referral_contribution(p_referred);
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_referrals(p_settled boolean DEFAULT NULL)
RETURNS TABLE(referred_guest_id uuid, guest_nickname text, referrer_listener_id uuid, referrer_nickname text,
              referrer_kyc_verified boolean, code text, registered_at timestamptz, window_end timestamptz, settled_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE win integer;
BEGIN
  PERFORM growth.require_admin('rewards.read');
  SELECT referral_window_days INTO win FROM growth.reward_settings;
  RETURN QUERY
    SELECT a.referred_guest_id, g.nickname, a.referrer_listener_id, l.nickname, growth.kyc_verified(a.referrer_listener_id),
           a.code, a.registered_at, a.registered_at + make_interval(days => win), a.settled_at
      FROM growth.referral_attributions a
      LEFT JOIN public.profiles g ON g.id = a.referred_guest_id
      LEFT JOIN public.profiles l ON l.id = a.referrer_listener_id
     WHERE p_settled IS NULL OR (a.settled_at IS NOT NULL) = p_settled
     ORDER BY a.registered_at DESC
     LIMIT 1000;
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_release_due_rewards(p_reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin('rewards.manage'); why text := growth.require_reason(p_reason); rw growth.reward_ledger; n integer := 0;
BEGIN
  FOR rw IN SELECT * FROM growth.reward_ledger WHERE status = 'held' AND hold_until <= now() ORDER BY created_at FOR UPDATE SKIP LOCKED LOOP
    CONTINUE WHEN NOT growth.flag_on(CASE rw.source_kind WHEN 'task' THEN 'opportunity.cash_rewards_enabled' ELSE 'opportunity.referral_rewards_enabled' END, rw.listener_id);
    CONTINUE WHEN support_private.is_blocked(rw.listener_id);
    CONTINUE WHEN rw.source_kind = 'referral' AND NOT growth.kyc_verified(rw.listener_id);
    PERFORM support_private.cash_post(rw.listener_id, 'bonus', rw.amount_paisa, rw.id,
      CASE rw.source_kind WHEN 'task' THEN 'অপরচুনিটি সেন্টার কাজের পুরস্কার' ELSE 'রেফারেল পুরস্কার' END);
    UPDATE growth.reward_ledger SET status = 'released', released_at = now(), released_by = admin_id WHERE id = rw.id;
    n := n + 1;
  END LOOP;
  PERFORM growth.audit(admin_id, 'reward.release_due', 'reward_ledger', why, jsonb_build_object('released', n));
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_reverse_reward(p_reward_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin('rewards.manage'); why text := growth.require_reason(p_reason);
BEGIN
  UPDATE growth.reward_ledger SET status = 'reversed', reversed_at = now(), reversed_by = admin_id, reversed_reason = why
   WHERE id = p_reward_id AND status = 'held';
  IF NOT FOUND THEN RAISE EXCEPTION 'not_held' USING ERRCODE = '22023'; END IF;
  PERFORM growth.audit(admin_id, 'reward.reverse', p_reward_id::text, why, '{}'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_review_task(p_participation_id uuid, p_approve boolean, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin('rewards.manage'); why text := growth.require_reason(p_reason); p growth.task_participations; hold integer;
BEGIN
  SELECT * INTO p FROM growth.task_participations WHERE id = p_participation_id FOR UPDATE;
  IF p.id IS NULL OR p.status NOT IN ('submitted','under_review','appealed') THEN
    RAISE EXCEPTION 'invalid_transition' USING ERRCODE = '22023';
  END IF;
  UPDATE growth.task_participations
     SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
         rejection_reason = CASE WHEN p_approve THEN NULL ELSE why END,
         reviewed_by = admin_id, reviewed_at = now()
   WHERE id = p.id;
  IF p_approve AND p.locked_reward_paisa IS NOT NULL THEN
    SELECT hold_days INTO hold FROM growth.reward_settings;
    INSERT INTO growth.reward_ledger(listener_id, source_kind, source_id, amount_paisa, hold_until, details)
      VALUES (p.listener_id, 'task', p.id, p.locked_reward_paisa, now() + make_interval(days => hold), jsonb_build_object('task_id', p.task_id))
      ON CONFLICT (source_kind, source_id) DO NOTHING;
  END IF;
  PERFORM growth.audit(admin_id, CASE WHEN p_approve THEN 'task.approve' ELSE 'task.reject' END, p.id::text, why,
                       jsonb_build_object('task_id', p.task_id, 'listener_id', p.listener_id, 'from', p.status, 'reward_paisa', p.locked_reward_paisa));
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_reward_list(p_status text DEFAULT NULL)
RETURNS TABLE(id uuid, listener_id uuid, listener_nickname text, source_kind text, source_id uuid, amount_paisa bigint,
              status text, hold_until timestamptz, details jsonb, created_at timestamptz, released_at timestamptz,
              released_by uuid, reversed_at timestamptz, reversed_by uuid, reversed_reason text,
              kyc_verified boolean, release_blocked_reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM growth.require_admin('rewards.read');
  RETURN QUERY
    SELECT r.id, r.listener_id, p.nickname, r.source_kind, r.source_id, r.amount_paisa, r.status, r.hold_until, r.details,
           r.created_at, r.released_at, r.released_by, r.reversed_at, r.reversed_by, r.reversed_reason,
           growth.kyc_verified(r.listener_id),
           CASE WHEN r.status <> 'held' THEN NULL
                WHEN r.hold_until > now() THEN 'hold'
                WHEN NOT growth.flag_on(CASE r.source_kind WHEN 'task' THEN 'opportunity.cash_rewards_enabled' ELSE 'opportunity.referral_rewards_enabled' END, r.listener_id) THEN 'flag_off'
                WHEN support_private.is_blocked(r.listener_id) THEN 'blocked'
                WHEN r.source_kind = 'referral' AND NOT growth.kyc_verified(r.listener_id) THEN 'kyc'
                ELSE NULL END
      FROM growth.reward_ledger r LEFT JOIN public.profiles p ON p.id = r.listener_id
     WHERE p_status IS NULL OR r.status = p_status
     ORDER BY r.created_at DESC
     LIMIT 500;
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_reward_settings()
RETURNS SETOF growth.reward_settings LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM growth.require_admin('rewards.read');
  RETURN QUERY SELECT * FROM growth.reward_settings;
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_rewards(p_status text DEFAULT NULL)
RETURNS SETOF growth.reward_ledger LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM growth.require_admin('rewards.read');
  RETURN QUERY SELECT * FROM growth.reward_ledger WHERE p_status IS NULL OR status = p_status ORDER BY created_at DESC LIMIT 500;
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_save_policy(p_doc text, p_title_bn text, p_body_bn text, p_audience text[], p_reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin('settings.manage'); why text := growth.require_reason(p_reason); v integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('growth.policy:' || p_doc));
  SELECT COALESCE(max(version), 0) + 1 INTO v FROM growth.policy_documents WHERE doc = p_doc;
  INSERT INTO growth.policy_documents(doc, version, title_bn, body_bn, audience, created_by)
    VALUES (p_doc, v, btrim(p_title_bn), p_body_bn, COALESCE(p_audience, ARRAY['a','b']), admin_id);
  PERFORM growth.audit(admin_id, 'policy.draft', p_doc || ':' || v, why, '{}'::jsonb);
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_save_task(
  p_id uuid, p_track text, p_title_bn text, p_instructions_bn text, p_verification text, p_proof_kind text,
  p_reward_kind text, p_badge_code text, p_max_participants integer, p_deadline_at timestamptz,
  p_requires_paid_disclosure boolean, p_requires_usage_consent boolean, p_active boolean, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin('rewards.manage'); why text := growth.require_reason(p_reason); tid uuid;
BEGIN
  IF p_id IS NULL THEN
    INSERT INTO growth.tasks(track, title_bn, instructions_bn, verification, proof_kind, reward_kind, badge_code, max_participants,
                             deadline_at, requires_paid_disclosure, requires_usage_consent, active, created_by)
    VALUES (p_track, btrim(p_title_bn), btrim(p_instructions_bn), p_verification, p_proof_kind, COALESCE(p_reward_kind, 'badge'), p_badge_code,
            p_max_participants, p_deadline_at, COALESCE(p_requires_paid_disclosure, false), COALESCE(p_requires_usage_consent, false),
            COALESCE(p_active, false), admin_id)
    RETURNING id INTO tid;
  ELSE
    UPDATE growth.tasks SET track = p_track, title_bn = btrim(p_title_bn), instructions_bn = btrim(p_instructions_bn),
           verification = p_verification, proof_kind = p_proof_kind, reward_kind = COALESCE(p_reward_kind, 'badge'),
           badge_code = p_badge_code, max_participants = p_max_participants, deadline_at = p_deadline_at,
           requires_paid_disclosure = COALESCE(p_requires_paid_disclosure, false),
           requires_usage_consent = COALESCE(p_requires_usage_consent, false), active = COALESCE(p_active, false), updated_at = now()
     WHERE id = p_id RETURNING id INTO tid;
    IF tid IS NULL THEN RAISE EXCEPTION 'task_not_found' USING ERRCODE = '22023'; END IF;
  END IF;
  PERFORM growth.audit(admin_id, CASE WHEN p_id IS NULL THEN 'task.create' ELSE 'task.update' END, tid::text, why,
                       jsonb_build_object('active', COALESCE(p_active, false), 'track', p_track));
  RETURN tid;
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_set_category_active(p_id text, p_active boolean, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin('settings.manage'); why text := growth.require_reason(p_reason);
BEGIN
  UPDATE growth.service_categories SET active = p_active, updated_at = now() WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_category' USING ERRCODE = '22023'; END IF;
  PERFORM growth.audit(admin_id, 'category.set_active', p_id, why, jsonb_build_object('active', p_active));
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_set_feature_flag(p_key text, p_enabled boolean, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin('flags.manage'); why text := growth.require_reason(p_reason); f growth.feature_flags;
BEGIN
  SELECT * INTO f FROM growth.feature_flags WHERE key = p_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_flag' USING ERRCODE = '22023'; END IF;
  IF p_enabled AND f.locked_off THEN RAISE EXCEPTION 'flag_locked_off' USING ERRCODE = '42501'; END IF;
  UPDATE growth.feature_flags SET enabled = p_enabled, updated_by = admin_id, updated_at = now() WHERE key = p_key;
  PERFORM growth.audit(admin_id, 'feature_flag.set', p_key, why, jsonb_build_object('from', f.enabled, 'to', p_enabled));
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_set_listener_level(p_listener_id uuid, p_level_code text, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin('users.manage'); why text := growth.require_reason(p_reason); old text;
BEGIN
  IF growth.role_of(p_listener_id) IS DISTINCT FROM 'b' THEN RAISE EXCEPTION 'listener_only' USING ERRCODE = '22023'; END IF;
  SELECT level_code INTO old FROM growth.listener_levels WHERE listener_id = p_listener_id;
  INSERT INTO growth.listener_levels(listener_id, level_code, updated_by) VALUES (p_listener_id, p_level_code, admin_id)
    ON CONFLICT (listener_id) DO UPDATE SET level_code = EXCLUDED.level_code, updated_by = EXCLUDED.updated_by, updated_at = now();
  PERFORM growth.audit(admin_id, 'listener_level.set', p_listener_id::text, why, jsonb_build_object('from', old, 'to', p_level_code));
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_set_reward_settings(p_hold_days integer, p_referral_window_days integer,
  p_direct_expense_per_minute_paisa integer, p_referral_share_bps integer, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin('rewards.manage'); why text := growth.require_reason(p_reason); o growth.reward_settings; n growth.reward_settings;
BEGIN
  SELECT * INTO o FROM growth.reward_settings FOR UPDATE;
  UPDATE growth.reward_settings SET hold_days = COALESCE(p_hold_days, hold_days),
         referral_window_days = COALESCE(p_referral_window_days, referral_window_days),
         direct_expense_per_minute_paisa = COALESCE(p_direct_expense_per_minute_paisa, direct_expense_per_minute_paisa),
         referral_share_bps = COALESCE(p_referral_share_bps, referral_share_bps),
         updated_by = admin_id, updated_at = now()
  RETURNING * INTO n;
  PERFORM growth.audit(admin_id, 'reward_settings.set', 'reward_settings', why, jsonb_build_object('from', to_jsonb(o) - 'id', 'to', to_jsonb(n) - 'id'));
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_set_task_reward(p_task_id uuid, p_reward_kind text, p_reward_paisa integer, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin('rewards.manage'); why text := growth.require_reason(p_reason);
BEGIN
  UPDATE growth.tasks SET reward_kind = p_reward_kind, reward_paisa = CASE WHEN p_reward_kind = 'cash' THEN p_reward_paisa END, updated_at = now()
   WHERE id = p_task_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'task_not_found' USING ERRCODE = '22023'; END IF;
  -- Already-accepted participations keep their locked amount (D6).
  PERFORM growth.audit(admin_id, 'task.set_reward', p_task_id::text, why, jsonb_build_object('reward_kind', p_reward_kind, 'reward_paisa', p_reward_paisa));
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_settle_referral(p_referred uuid, p_reason text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin('rewards.manage'); why text := growth.require_reason(p_reason); a growth.referral_attributions; c record; hold integer;
BEGIN
  SELECT * INTO a FROM growth.referral_attributions WHERE referred_guest_id = p_referred FOR UPDATE;
  IF a.referred_guest_id IS NULL THEN RAISE EXCEPTION 'not_referred' USING ERRCODE = '22023'; END IF;
  IF a.settled_at IS NOT NULL THEN RAISE EXCEPTION 'already_settled' USING ERRCODE = '22023'; END IF;
  SELECT * INTO c FROM growth.referral_contribution(p_referred);
  IF c.window_end > now() THEN RAISE EXCEPTION 'window_not_over' USING ERRCODE = '22023'; END IF;
  UPDATE growth.referral_attributions SET settled_at = now() WHERE referred_guest_id = p_referred;
  IF c.reward_paisa > 0 THEN
    SELECT hold_days INTO hold FROM growth.reward_settings;
    INSERT INTO growth.reward_ledger(listener_id, source_kind, source_id, amount_paisa, hold_until, details)
      VALUES (a.referrer_listener_id, 'referral', p_referred, c.reward_paisa, now() + make_interval(days => hold), to_jsonb(c));
  END IF;
  PERFORM growth.audit(admin_id, 'referral.settle', p_referred::text, why, to_jsonb(c));
  RETURN c.reward_paisa;
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_task_queue()
RETURNS TABLE(participation_id uuid, task_id uuid, task_title_bn text, listener_id uuid, listener_nickname text, status text,
              proof text, usage_consent boolean, appeal_text text, submitted_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM growth.require_admin('rewards.read');
  RETURN QUERY
    SELECT p.id, t.id, t.title_bn, p.listener_id, pr.nickname, p.status, p.proof, p.usage_consent, p.appeal_text, p.submitted_at
      FROM growth.task_participations p
      JOIN growth.tasks t ON t.id = p.task_id
      LEFT JOIN public.profiles pr ON pr.id = p.listener_id
     WHERE p.status IN ('submitted','under_review','appealed')
     ORDER BY p.submitted_at NULLS LAST;
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_tasks()
RETURNS TABLE(id uuid, title_bn text, track text, reward_kind text, reward_paisa integer, active boolean,
              max_participants integer, deadline_at timestamptz, updated_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM growth.require_admin('rewards.read');
  RETURN QUERY SELECT t.id, t.title_bn, t.track, t.reward_kind, t.reward_paisa, t.active, t.max_participants, t.deadline_at, t.updated_at
    FROM growth.tasks t ORDER BY t.updated_at DESC;
END $$;

REVOKE ALL ON FUNCTION growth.require_admin(text) FROM PUBLIC;

COMMIT;
