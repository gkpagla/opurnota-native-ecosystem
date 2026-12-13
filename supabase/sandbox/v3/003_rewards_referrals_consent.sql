-- Opurnota V3: reward balance, referrals and consent timing (owner decisions D1, D5, D6, D7, D10, D11).
-- Source: docs/decisions/v3-decisions.md @ 74b5362.
--
-- SANDBOX ONLY. Production needs the owner's explicit approval for this migration.
-- Cash flags (`opportunity.cash_rewards_enabled`, `opportunity.referral_rewards_enabled`) stay locked OFF,
-- so in production nothing here can create or move money until a separate approved migration unlocks them.
--
-- Live objects: no ALTER, trigger or FK on live tables. The only write to live money is the one-time
-- release of a reward through the existing `support_private.cash_post(…, 'bonus', …)` (D1), keyed by the
-- reward id so the live UNIQUE(kind, source) makes a second transfer impossible.

BEGIN;

-- ---------------------------------------------------------------------------
-- Admin settings (D1 hold time, D5 expense + window, profit share cap)
-- ---------------------------------------------------------------------------
CREATE TABLE growth.reward_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  hold_days integer NOT NULL DEFAULT 7 CHECK (hold_days BETWEEN 0 AND 90),
  referral_window_days integer NOT NULL DEFAULT 30 CHECK (referral_window_days BETWEEN 1 AND 365),
  direct_expense_per_minute_paisa integer NOT NULL DEFAULT 0 CHECK (direct_expense_per_minute_paisa >= 0),
  referral_share_bps integer NOT NULL DEFAULT 2000 CHECK (referral_share_bps BETWEEN 0 AND 10000),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO growth.reward_settings DEFAULT VALUES;
ALTER TABLE growth.reward_settings ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Cash tasks (D6: Admin sets a fixed reward per task; locked when the Listener accepts)
-- ---------------------------------------------------------------------------
ALTER TABLE growth.tasks DROP CONSTRAINT tasks_reward_kind_check;
ALTER TABLE growth.tasks ADD COLUMN reward_paisa integer;
ALTER TABLE growth.tasks ADD CONSTRAINT tasks_reward_kind_check CHECK (reward_kind IN ('none','badge','cash'));
ALTER TABLE growth.tasks ADD CONSTRAINT tasks_cash_amount_check CHECK (
  CASE WHEN reward_kind = 'cash' THEN COALESCE(reward_paisa BETWEEN 1 AND 10000000, false) ELSE reward_paisa IS NULL END);
ALTER TABLE growth.task_participations ADD COLUMN locked_reward_paisa integer CHECK (locked_reward_paisa IS NULL OR locked_reward_paisa > 0);

-- ---------------------------------------------------------------------------
-- KYC hook (D11). Filled by the KYC work (plan step 8). Until then nobody counts as verified.
-- ---------------------------------------------------------------------------
CREATE TABLE growth.kyc_verified_listeners (
  listener_id uuid PRIMARY KEY,
  verified_at timestamptz NOT NULL DEFAULT now(),
  verified_by uuid NOT NULL
);
ALTER TABLE growth.kyc_verified_listeners ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION growth.kyc_verified(p_listener uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM growth.kyc_verified_listeners k WHERE k.listener_id = p_listener)
$$;

-- ---------------------------------------------------------------------------
-- Reward balance (D1): separate ledger; held -> released (one transfer) or reversed.
-- ---------------------------------------------------------------------------
CREATE TABLE growth.reward_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listener_id uuid NOT NULL,
  source_kind text NOT NULL CHECK (source_kind IN ('task','referral')),
  source_id uuid NOT NULL,
  amount_paisa bigint NOT NULL CHECK (amount_paisa > 0),
  status text NOT NULL DEFAULT 'held' CHECK (status IN ('held','released','reversed')),
  hold_until timestamptz NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  released_by uuid,
  reversed_at timestamptz,
  reversed_by uuid,
  reversed_reason text,
  UNIQUE (source_kind, source_id)          -- one reward per approved task participation / referral
);
CREATE INDEX reward_ledger_listener ON growth.reward_ledger(listener_id, status);
ALTER TABLE growth.reward_ledger ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Referrals (D5, D7, D11)
-- ---------------------------------------------------------------------------
CREATE TABLE growth.referral_codes (
  listener_id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{8}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE growth.referral_attributions (
  referred_guest_id uuid PRIMARY KEY,      -- a Guest can be attributed once
  referrer_listener_id uuid NOT NULL,
  code text NOT NULL,
  registered_at timestamptz NOT NULL,      -- Guest profile creation time (window start, D5)
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz
);
ALTER TABLE growth.referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth.referral_attributions ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Consent timing (D10): notice board for 7 days after publish, then consent required.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.v3_consent_required()
RETURNS TABLE(doc text, version integer, title_bn text, required_since timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor(); r text := growth.role_of(uid);
BEGIN
  IF NOT growth.flag_on('policy.consent_gate', uid) THEN RETURN; END IF;
  RETURN QUERY
    SELECT d.doc, d.version, d.title_bn, d.published_at + interval '7 days'
      FROM growth.policy_documents d
     WHERE d.published_at IS NOT NULL AND (r = 'admin' OR r = ANY (d.audience))
       AND d.version = (SELECT max(d2.version) FROM growth.policy_documents d2 WHERE d2.doc = d.doc AND d2.published_at IS NOT NULL)
       AND d.published_at + interval '7 days' <= now()
       AND NOT EXISTS (SELECT 1 FROM growth.policy_consents c WHERE c.user_id = uid AND c.doc = d.doc AND c.version = d.version)
     ORDER BY d.doc;
END $$;

-- ---------------------------------------------------------------------------
-- Settings RPCs
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.v3_admin_reward_settings()
RETURNS SETOF growth.reward_settings LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM growth.require_admin();
  RETURN QUERY SELECT * FROM growth.reward_settings;
END $$;

CREATE FUNCTION public.v3_admin_set_reward_settings(p_hold_days integer, p_referral_window_days integer,
  p_direct_expense_per_minute_paisa integer, p_referral_share_bps integer, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin(); why text := growth.require_reason(p_reason); o growth.reward_settings; n growth.reward_settings;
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

-- ---------------------------------------------------------------------------
-- Task RPC updates (cash tasks, D6 lock at accept, reward on approval)
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.v3_admin_set_task_reward(p_task_id uuid, p_reward_kind text, p_reward_paisa integer, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin(); why text := growth.require_reason(p_reason);
BEGIN
  UPDATE growth.tasks SET reward_kind = p_reward_kind, reward_paisa = CASE WHEN p_reward_kind = 'cash' THEN p_reward_paisa END, updated_at = now()
   WHERE id = p_task_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'task_not_found' USING ERRCODE = '22023'; END IF;
  -- Already-accepted participations keep their locked amount (D6).
  PERFORM growth.audit(admin_id, 'task.set_reward', p_task_id::text, why, jsonb_build_object('reward_kind', p_reward_kind, 'reward_paisa', p_reward_paisa));
END $$;

CREATE OR REPLACE FUNCTION public.v3_start_task(p_task_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor(); t growth.tasks; pid uuid; taken integer;
BEGIN
  IF growth.role_of(uid) <> 'b' THEN RAISE EXCEPTION 'listener_only' USING ERRCODE = '42501'; END IF;
  PERFORM growth.require_flag('opportunity.centre_enabled', uid);
  SELECT * INTO t FROM growth.tasks WHERE id = p_task_id FOR UPDATE;
  IF NOT FOUND OR NOT t.active OR (t.deadline_at IS NOT NULL AND t.deadline_at <= now()) THEN
    RAISE EXCEPTION 'task_unavailable' USING ERRCODE = '22023';
  END IF;
  IF t.reward_kind = 'cash' THEN PERFORM growth.require_flag('opportunity.cash_rewards_enabled', uid); END IF;
  SELECT id INTO pid FROM growth.task_participations WHERE task_id = p_task_id AND listener_id = uid;
  IF pid IS NOT NULL THEN RETURN pid; END IF;
  SELECT count(*) INTO taken FROM growth.task_participations WHERE task_id = p_task_id;
  IF t.max_participants IS NOT NULL AND taken >= t.max_participants THEN
    RAISE EXCEPTION 'task_full' USING ERRCODE = '22023';
  END IF;
  INSERT INTO growth.task_participations(task_id, listener_id, status, locked_reward_paisa)
    VALUES (p_task_id, uid, 'started', CASE WHEN t.reward_kind = 'cash' THEN t.reward_paisa END)
    RETURNING id INTO pid;
  RETURN pid;
END $$;

CREATE OR REPLACE FUNCTION public.v3_admin_review_task(p_participation_id uuid, p_approve boolean, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin(); why text := growth.require_reason(p_reason); p growth.task_participations; hold integer;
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

-- ---------------------------------------------------------------------------
-- Referral RPCs
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.v3_my_referral_code()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor(); c text;
BEGIN
  IF growth.role_of(uid) <> 'b' THEN RAISE EXCEPTION 'listener_only' USING ERRCODE = '42501'; END IF;
  PERFORM growth.require_flag('opportunity.referral_rewards_enabled', uid);
  SELECT code INTO c FROM growth.referral_codes WHERE listener_id = uid;
  WHILE c IS NULL LOOP
    c := upper(substr(translate(encode(extensions.gen_random_bytes(12), 'base64'), '+/=0O1IL', ''), 1, 8));
    IF length(c) <> 8 THEN c := NULL; CONTINUE; END IF;
    BEGIN
      INSERT INTO growth.referral_codes(listener_id, code) VALUES (uid, c);
    EXCEPTION WHEN unique_violation THEN
      SELECT code INTO c FROM growth.referral_codes WHERE listener_id = uid;  -- concurrent call or code clash
    END;
  END LOOP;
  RETURN c;
END $$;

-- Guest enters a code once, within the referral window from their registration.
CREATE FUNCTION public.v3_claim_referral(p_code text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor(); ref uuid; reg timestamptz; win integer;
BEGIN
  IF growth.role_of(uid) <> 'a' THEN RAISE EXCEPTION 'guest_only' USING ERRCODE = '42501'; END IF;
  PERFORM growth.require_flag('opportunity.referral_rewards_enabled', uid);
  SELECT listener_id INTO ref FROM growth.referral_codes WHERE code = upper(btrim(p_code));
  IF ref IS NULL OR support_private.is_blocked(ref) THEN RAISE EXCEPTION 'unknown_code' USING ERRCODE = '22023'; END IF;
  SELECT created_at INTO reg FROM public.profiles WHERE id = uid;
  SELECT referral_window_days INTO win FROM growth.reward_settings;
  IF reg + make_interval(days => win) <= now() THEN RAISE EXCEPTION 'referral_window_over' USING ERRCODE = '22023'; END IF;
  INSERT INTO growth.referral_attributions(referred_guest_id, referrer_listener_id, code, registered_at)
    VALUES (uid, ref, upper(btrim(p_code)), reg);
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'already_referred' USING ERRCODE = '22023';
END $$;

-- D5 + D7: contribution from the referred Guest's paid sessions in the window, excluding sessions with the
-- referrer, minus Listener earnings, Admin per-minute expense and refunds. Free seconds never create a charge.
-- Live has no separate bonus-balance or chargeback ledger yet; if one is added it must be subtracted here.
CREATE FUNCTION growth.referral_contribution(p_referred uuid)
RETURNS TABLE(window_end timestamptz, usage_paisa bigint, listener_paisa bigint, expense_paisa bigint, refund_paisa bigint,
              contribution_paisa bigint, reward_paisa bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH a AS (SELECT * FROM growth.referral_attributions WHERE referred_guest_id = p_referred),
  s AS (SELECT * FROM growth.reward_settings),
  w AS (SELECT a.*, a.registered_at + make_interval(days => s.referral_window_days) AS wend, s.* FROM a, s),
  d AS (
    SELECT dp.id, dp.listener_id, dp.paid_seconds,
           -(SELECT l.paisa FROM public.cash_ledger l WHERE l.kind = 'charge' AND l.source = dp.id AND l.user_id = w.referred_guest_id) AS charge,
           (SELECT l.paisa FROM public.cash_ledger l WHERE l.kind = 'earning' AND l.source = dp.id) AS earning
      FROM w JOIN public.cash_dispatches dp ON dp.caller_id = w.referred_guest_id
     WHERE dp.closed_at IS NOT NULL AND dp.closed_at >= w.registered_at AND dp.closed_at < w.wend
       AND dp.listener_id IS DISTINCT FROM w.referrer_listener_id
  ),
  t AS (
    SELECT COALESCE(sum(charge), 0)::bigint AS usage,
           COALESCE(sum(earning) FILTER (WHERE charge > 0), 0)::bigint AS earn,
           COALESCE(sum(ceil(COALESCE(paid_seconds, 0) / 60.0)) FILTER (WHERE charge > 0), 0)::bigint AS minutes
      FROM d WHERE charge IS NOT NULL
  ),
  r AS (
    SELECT COALESCE(sum(l.paisa), 0)::bigint AS refunds
      FROM w JOIN public.cash_ledger l ON l.user_id = w.referred_guest_id AND l.kind = 'refund'
     WHERE l.created_at >= w.registered_at AND l.created_at < w.wend
  )
  SELECT w.wend, t.usage, t.earn, t.minutes * w.direct_expense_per_minute_paisa, r.refunds,
         t.usage - t.earn - t.minutes * w.direct_expense_per_minute_paisa - r.refunds,
         greatest(0, t.usage - t.earn - t.minutes * w.direct_expense_per_minute_paisa - r.refunds) * w.referral_share_bps / 10000
    FROM w, t, r
$$;

CREATE FUNCTION public.v3_admin_referral_preview(p_referred uuid)
RETURNS TABLE(window_end timestamptz, usage_paisa bigint, listener_paisa bigint, expense_paisa bigint, refund_paisa bigint,
              contribution_paisa bigint, reward_paisa bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM growth.require_admin();
  RETURN QUERY SELECT * FROM growth.referral_contribution(p_referred);
END $$;

-- Settle once after the window ends: creates a held reward (or none if contribution is not positive).
CREATE FUNCTION public.v3_admin_settle_referral(p_referred uuid, p_reason text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin(); why text := growth.require_reason(p_reason); a growth.referral_attributions; c record; hold integer;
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

-- ---------------------------------------------------------------------------
-- Reward balance RPCs (D1, D11)
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.v3_my_rewards()
RETURNS TABLE(held_paisa bigint, awaiting_kyc_paisa bigint, released_paisa bigint, items jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor(); kyc boolean;
BEGIN
  IF growth.role_of(uid) <> 'b' THEN RAISE EXCEPTION 'listener_only' USING ERRCODE = '42501'; END IF;
  PERFORM growth.require_flag('opportunity.centre_enabled', uid);
  kyc := growth.kyc_verified(uid);
  RETURN QUERY
    SELECT COALESCE(sum(amount_paisa) FILTER (WHERE status = 'held' AND (source_kind <> 'referral' OR kyc OR hold_until > now())), 0)::bigint,
           COALESCE(sum(amount_paisa) FILTER (WHERE status = 'held' AND source_kind = 'referral' AND NOT kyc AND hold_until <= now()), 0)::bigint,
           COALESCE(sum(amount_paisa) FILTER (WHERE status = 'released'), 0)::bigint,
           COALESCE(jsonb_agg(jsonb_build_object('id', id, 'source_kind', source_kind, 'amount_paisa', amount_paisa, 'status', status,
                     'hold_until', hold_until, 'released_at', released_at, 'reversed_reason', reversed_reason) ORDER BY created_at DESC), '[]'::jsonb)
      FROM growth.reward_ledger WHERE listener_id = uid;
END $$;

CREATE FUNCTION public.v3_admin_rewards(p_status text DEFAULT NULL)
RETURNS SETOF growth.reward_ledger LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM growth.require_admin();
  RETURN QUERY SELECT * FROM growth.reward_ledger WHERE p_status IS NULL OR status = p_status ORDER BY created_at DESC LIMIT 500;
END $$;

CREATE FUNCTION public.v3_admin_reverse_reward(p_reward_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin(); why text := growth.require_reason(p_reason);
BEGIN
  UPDATE growth.reward_ledger SET status = 'reversed', reversed_at = now(), reversed_by = admin_id, reversed_reason = why
   WHERE id = p_reward_id AND status = 'held';
  IF NOT FOUND THEN RAISE EXCEPTION 'not_held' USING ERRCODE = '22023'; END IF;
  PERFORM growth.audit(admin_id, 'reward.reverse', p_reward_id::text, why, '{}'::jsonb);
END $$;

-- Releases every reward whose hold has ended: one transfer each into the main wallet (D1).
-- Referral rewards wait in the reward balance until the Listener is KYC-verified (D11).
CREATE FUNCTION public.v3_admin_release_due_rewards(p_reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin(); why text := growth.require_reason(p_reason); rw growth.reward_ledger; n integer := 0;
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

COMMIT;
