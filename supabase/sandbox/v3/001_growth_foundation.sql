-- Opurnota V3 growth foundation (additive only).
--
-- SANDBOX ONLY. Do not apply to production without the owner's explicit approval
-- for this specific migration (AGENTS.md, AI-Handoff-Checkpoint.md).
--
-- What this adds:
--   * schema `growth` with feature flags, 13 service categories, listener category tags,
--     session topic tags, policy versions and consent records, report categories,
--     non-cash Opportunity Centre tasks, achievement levels and an append-only audit log.
--   * `public.v3_*` RPCs (SECURITY DEFINER) as the only way clients reach these tables.
--
-- What this does NOT do:
--   * No ALTER, trigger, foreign key or grant change on any existing live table or function.
--     Rows that point at live tables (profiles, cash_dispatches, reports) are validated inside
--     the RPCs instead of with foreign keys, so live tables get no new RI triggers.
--   * No money: no reward ledger, no budget, no wallet writes, no referral payouts.
--     Money flags exist but are locked OFF and cannot be enabled through any RPC.
--
-- Grants are in 002_growth_grants.sql so they can be re-applied after a blanket REVOKE.

BEGIN;

CREATE SCHEMA growth;
REVOKE ALL ON SCHEMA growth FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- Audit log (append-only)
-- ---------------------------------------------------------------------------
CREATE TABLE growth.audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid,
  action text NOT NULL,
  target text NOT NULL,
  reason text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION growth.audit_log_is_append_only()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'growth.audit_log is append-only';
END $$;

CREATE TRIGGER audit_log_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON growth.audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION growth.audit_log_is_append_only();

-- ---------------------------------------------------------------------------
-- Feature flags (server-side source of truth; everything risky starts OFF)
-- ---------------------------------------------------------------------------
CREATE TABLE growth.feature_flags (
  key text PRIMARY KEY CHECK (key ~ '^[a-z0-9_]+(\.[a-z0-9_]+)+$'),
  enabled boolean NOT NULL DEFAULT false,
  -- Same shape as the admin foundation (PR 7) so this is the single flag store.
  rollout_percent integer NOT NULL DEFAULT 100 CHECK (rollout_percent BETWEEN 0 AND 100),
  allowed_roles text[] NOT NULL DEFAULT ARRAY['a','b','admin'] CHECK (allowed_roles <@ ARRAY['a','b','admin'] AND cardinality(allowed_roles) > 0),
  min_app_version text NOT NULL DEFAULT '0.1.0' CHECK (min_app_version ~ '^\d{1,3}\.\d{1,3}\.\d{1,3}$'),
  kill_switch boolean NOT NULL DEFAULT false,
  description text NOT NULL,
  -- Money-related flags: cannot be switched ON through RPC. Enabling needs a separate,
  -- owner-approved migration after the money decisions (D1, D5, D6, D7, D11).
  locked_off boolean NOT NULL DEFAULT false,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT (locked_off AND enabled))
);

INSERT INTO growth.feature_flags(key, enabled, allowed_roles, description, locked_off) VALUES
  ('terminology.session_mode_v3',          true,  ARRAY['a','b','admin'], 'Session wording in user-facing text (UI only, no data change)', false),
  ('safety.community_policy_guard',        true,  ARRAY['a','b','admin'], 'Community policy text and in-session safety reminder', false),
  ('categories.listener_profile_tags',     false, ARRAY['b','admin'],     'Listeners pick comfortable service categories', false),
  ('categories.guest_discovery_filter',    false, ARRAY['a','admin'],     'Guests filter listeners by category and tag a session topic', false),
  ('policy.consent_gate',                  false, ARRAY['a','b','admin'], 'Ask users to accept current policy versions', false),
  ('achievements.listener_tiers',          false, ARRAY['a','b','admin'], 'Listener achievement badges (no money)', false),
  ('opportunity.centre_enabled',           false, ARRAY['b','admin'],     'Opportunity Centre with non-cash tasks', false),
  ('opportunity.cash_rewards_enabled',     false, ARRAY['b','admin'],     'Cash task rewards (locked until owner approves production)', true),
  ('opportunity.referral_rewards_enabled', false, ARRAY['a','b','admin'],     'Referral rewards (locked until owner approves production and legal review)', true),
  -- Native app flags from packages/feature-flags registry (same defaults and roles).
  ('ux.dark_theme',                        true,  ARRAY['a','b','admin'], 'Light and Dark theme switcher', false),
  ('ux.haptics',                           true,  ARRAY['a','b','admin'], 'Native haptic feedback on primary actions and incoming sessions', false),
  ('ux.skeleton_loaders',                  true,  ARRAY['a','b','admin'], 'Skeleton placeholders during network loads', false),
  ('ux.auto_responsive_scale',             true,  ARRAY['a','b','admin'], 'Auto-adjust layout across mobile screen sizes', false),
  ('offline.cache',                        true,  ARRAY['a','b','admin'], 'Offline read-through cache for profile, announcements and history', false),
  ('calls.network_auto_reconnect',         true,  ARRAY['a','b','admin'], 'Automatic media/signaling recovery on transient mobile drops', false),
  ('calls.native_incoming_ui',             true,  ARRAY['b'],             'Android full-screen incoming session experience', false),
  ('calls.fullscreen_incoming_popup',      true,  ARRAY['b'],             'Wake and lock-screen incoming session popup', false),
  ('calls.oem_battery_guard_prompt',       true,  ARRAY['b'],             'Guided battery optimisation and full-screen intent setup', false),
  ('calls.proximity_earpiece_routing',     true,  ARRAY['a','b'],         'Earpiece + proximity for audio, speaker for video', false),
  ('profile.listener_photo_bio',           true,  ARRAY['a','b'],         'Listener profile photo and short bio', false),
  ('auth.registration_otp_enabled',        false, ARRAY['a','b','admin'], 'Require SMS/OTP at registration (needs an SMS provider)', false),
  ('ai.smart_matching',                    false, ARRAY['a'],             'Smart listener ranking suggestions', false),
  ('social.favorites',                     false, ARRAY['a'],             'Favorite listeners quick-access list', false),
  -- Tied to money or unbuilt backend: locked until owner decisions.
  ('calls.scheduled_bookings',             false, ARRAY['a','b'],         'Scheduled session booking (booking backend and money rules pending)', true),
  ('gamification.badges_streaks',          false, ARRAY['a','b'],         'Streaks, referrals and coupons (money decisions pending)', true),
  ('wallet.tips_additive',                 false, ARRAY['a','b'],         'Tips/gifts (needs separate approved money contract)', true);

-- ---------------------------------------------------------------------------
-- Service categories (V3 section 03). Ids match packages/shared-core SERVICE_CATEGORIES_V3.
-- ---------------------------------------------------------------------------
CREATE TABLE growth.service_categories (
  id text PRIMARY KEY CHECK (id ~ '^[a-z_]+$'),
  label_bn text NOT NULL,
  label_en text NOT NULL,
  description_bn text NOT NULL,
  sort_order integer NOT NULL,
  active boolean NOT NULL DEFAULT true,
  scheduled_only boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO growth.service_categories(id, label_bn, label_en, description_bn, sort_order, active, scheduled_only) VALUES
  ('friendly_talk',        'ফ্রেন্ডলি টক সেশন',             'Friendly Talk Session',        'সহজ, আন্তরিক ও বন্ধুত্বপূর্ণ আলাপচারিতা', 1, true, false),
  ('mon_khule_bolun',      'মন খুলে বলুন',                  'Open Heart Conversation',      'মনের জমে থাকা কথা নির্দ্বিধায় ভাগ করে নিন', 2, true, false),
  ('probasher_golpo',      'প্রবাসের গল্প',                  'Expat & Diaspora Stories',     'প্রবাস জীবনের অনুভূতি, স্মৃতি ও দৈনন্দিন গল্প', 3, true, false),
  ('diner_golpo',          'দিনের গল্প',                     'Daily Life Stories',           'সারাদিনের ভালো-মন্দ অভিজ্ঞতা শেয়ার করুন', 4, true, false),
  ('anondo_bhagabhagi',    'আনন্দ ভাগাভাগি',                 'Share Happiness',              'জীবনের ছোট-বড় খুশির মুহূর্ত একসাথে উদযাপন', 5, true, false),
  ('ekakitter_shongi',     'একাকিত্বের সঙ্গী',               'Companionship for Loneliness', 'নীরব সময়ে একজন মনোযোগী শ্রোতার সঙ্গ', 6, true, false),
  ('jiboner_oviggota',     'জীবনের অভিজ্ঞতা',                'Life Experiences',             'বাস্তব জীবনের শেখা ও অভিজ্ঞতা বিনিময়', 7, true, false),
  ('onupreronamulok',      'অনুপ্রেরণামূলক আলোচনা',          'Motivational Discussion',      'ইতিবাচক চিন্তা ও এগিয়ে যাওয়ার অনুপ্রেরণা', 8, true, false),
  ('study_career',         'পড়াশোনা ও ক্যারিয়ার আলোচনা',     'Study & Career Talk',          'পড়াশোনা, লক্ষ্য ও ক্যারিয়ার ভাবনা নিয়ে আলোচনা', 9, true, false),
  ('hobby_interest',       'শখ ও আগ্রহ',                     'Hobbies & Interests',          'ভ্রমণ, রান্না, খেলাধুলা বা প্রিয় শখ নিয়ে গল্প', 10, true, false),
  ('books_cinema_culture', 'বই, সিনেমা ও সংস্কৃতি',            'Books, Cinema & Culture',      'পছন্দের বই, গান, নাটক ও সিনেমা নিয়ে আড্ডা', 11, true, false),
  ('language_practice',    'ল্যাঙ্গুয়েজ প্র্যাকটিস সেশন',      'Language Practice Session',    'কথোপকথনের মাধ্যমে বাংলা বা ইংরেজি চর্চা', 12, true, false),
  -- Booking is not built yet, so the scheduled category starts inactive.
  ('scheduled_friendly',   'শিডিউলড ফ্রেন্ডলি সেশন',          'Scheduled Friendly Session',   'নির্ধারিত সময়ে আগে থেকে বুক করা সেশন', 13, false, true);

CREATE TABLE growth.listener_categories (
  listener_id uuid NOT NULL,          -- public.profiles.id, checked in RPC (no FK to live table)
  category_id text NOT NULL REFERENCES growth.service_categories(id),
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (listener_id, category_id)
);
CREATE UNIQUE INDEX listener_categories_one_primary ON growth.listener_categories(listener_id) WHERE is_primary;

-- Topic a guest picked for an instant session. Display only: live dispatch is unchanged.
CREATE TABLE growth.session_topics (
  dispatch_id uuid PRIMARY KEY,       -- public.cash_dispatches.id, checked in RPC
  guest_id uuid NOT NULL,
  category_id text NOT NULL REFERENCES growth.service_categories(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Policy versions and consent (V3 section 10)
-- ---------------------------------------------------------------------------
CREATE TABLE growth.policy_documents (
  doc text NOT NULL CHECK (doc IN ('community','terms','privacy','refund','listener_agreement')),
  version integer NOT NULL CHECK (version > 0),
  title_bn text NOT NULL,
  body_bn text NOT NULL,
  audience text[] NOT NULL DEFAULT ARRAY['a','b'] CHECK (audience <@ ARRAY['a','b']),
  -- Only reviewed documents get published_at. Terms/Privacy/Refund wait for legal review (D9).
  published_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (doc, version)
);

INSERT INTO growth.policy_documents(doc, version, title_bn, body_bn, audience, published_at) VALUES
  ('community', 1, 'শালীনতা ও নিরাপদ ব্যবহারের নীতিমালা',
   'অপূর্ণতা একটি সম্মানজনক ও বন্ধুত্বপূর্ণ কথোপকথনভিত্তিক সেবামূলক প্ল্যাটফর্ম।' || E'\n\n' ||
   'এখানে যৌন উদ্দেশ্যপ্রণোদিত কথোপকথন, অশ্লীল আচরণ, নগ্নতা প্রদর্শন, যৌনসেবার প্রস্তাব, যৌন হয়রানি, অনৈতিক কার্যকলাপ, ব্ল্যাকমেইল এবং ব্যক্তিগত তথ্যের অপব্যবহার সম্পূর্ণ নিষিদ্ধ।' || E'\n\n' ||
   'কোনো ব্যবহারকারীকে অনিচ্ছাকৃত কথোপকথন চালিয়ে যেতে বাধ্য করা যাবে না।' || E'\n\n' ||
   'নীতিমালা লঙ্ঘনের অভিযোগ যাচাই সাপেক্ষে সংশ্লিষ্ট অ্যাকাউন্ট সীমিত, সাময়িক স্থগিত অথবা স্থায়ীভাবে বন্ধ করা হতে পারে।',
   ARRAY['a','b'], now());

CREATE TABLE growth.policy_consents (
  user_id uuid NOT NULL,
  doc text NOT NULL,
  version integer NOT NULL,
  age_confirmed boolean NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, doc, version),
  FOREIGN KEY (doc, version) REFERENCES growth.policy_documents(doc, version)
);

-- ---------------------------------------------------------------------------
-- Report categories (adds detail to live public.reports rows without altering them)
-- ---------------------------------------------------------------------------
CREATE TABLE growth.report_details (
  report_id uuid PRIMARY KEY,         -- public.reports.id, checked in RPC
  category text NOT NULL CHECK (category IN ('sexual_content','harassment','blackmail','fraud','unauthorized_recording','illegal_activity','other')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Achievement levels (V3 section 08). Badges only, no money.
-- ---------------------------------------------------------------------------
CREATE TABLE growth.achievement_levels (
  code text PRIMARY KEY,
  rank integer NOT NULL UNIQUE,
  label_bn text NOT NULL,
  qualification_bn text NOT NULL
);

INSERT INTO growth.achievement_levels(code, rank, label_bn, qualification_bn) VALUES
  ('starter',    1, 'স্টার্টার',    'অনুমোদিত অনবোর্ডিং'),
  ('rising',     2, 'রাইজিং',      'ধারাবাহিক সেবা'),
  ('silver',     3, 'সিলভার',      'যাচাইকৃত মানের মাইলফলক'),
  ('gold',       4, 'গোল্ড',       'অতিথি সন্তুষ্টি ও প্রবৃদ্ধি'),
  ('platinum',   5, 'প্লাটিনাম',    'দীর্ঘমেয়াদি পেশাদার পারফরম্যান্স'),
  ('ambassador', 6, 'অ্যাম্বাসেডর', 'অনুমোদিত মার্কেটিং ও মেন্টরিং');

CREATE TABLE growth.listener_levels (
  listener_id uuid PRIMARY KEY,
  level_code text NOT NULL REFERENCES growth.achievement_levels(code),
  updated_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Opportunity Centre tasks (V3 sections 05-06), NON-CASH only in this migration.
-- ---------------------------------------------------------------------------
CREATE TABLE growth.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  track text NOT NULL CHECK (track IN ('guest_growth','listener_growth','guest_satisfaction','creative_content','personal_growth')),
  title_bn text NOT NULL CHECK (length(btrim(title_bn)) BETWEEN 3 AND 120),
  instructions_bn text NOT NULL CHECK (length(btrim(instructions_bn)) BETWEEN 10 AND 4000),
  verification text NOT NULL CHECK (verification IN ('automatic','manual')),
  proof_kind text NOT NULL CHECK (proof_kind IN ('none','link','text')),
  -- Cash rewards are out of scope until owner decisions; the column only allows non-cash kinds.
  reward_kind text NOT NULL DEFAULT 'badge' CHECK (reward_kind IN ('none','badge')),
  badge_code text,
  max_participants integer CHECK (max_participants IS NULL OR max_participants > 0),
  deadline_at timestamptz,
  requires_paid_disclosure boolean NOT NULL DEFAULT false,
  requires_usage_consent boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE growth.task_participations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES growth.tasks(id),
  listener_id uuid NOT NULL,
  -- Same state names as packages/shared-core TaskSubmissionStatus (minus money states).
  status text NOT NULL CHECK (status IN ('started','submitted','under_review','approved','rejected','appealed')),
  proof text CHECK (proof IS NULL OR length(proof) <= 2000),
  usage_consent boolean NOT NULL DEFAULT false,
  rejection_reason text,
  appeal_text text,
  reviewed_by uuid,
  started_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  reviewed_at timestamptz,
  UNIQUE (task_id, listener_id)       -- one participation per listener per task
);

-- No direct table access for client roles; RLS on as a second guard.
ALTER TABLE growth.audit_log            ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth.feature_flags        ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth.service_categories   ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth.listener_categories  ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth.session_topics       ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth.policy_documents     ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth.policy_consents      ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth.report_details       ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth.achievement_levels   ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth.listener_levels      ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth.tasks                ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth.task_participations  ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------
CREATE FUNCTION growth.role_of(p_user uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT role FROM public.profiles WHERE id = p_user
$$;

-- Current caller: signed in, has a profile, not blocked/closed.
CREATE FUNCTION growth.actor()
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL OR growth.role_of(uid) IS NULL THEN
    RAISE EXCEPTION 'not_signed_in' USING ERRCODE = '42501';
  END IF;
  IF support_private.is_blocked(uid) THEN
    RAISE EXCEPTION 'account_blocked' USING ERRCODE = '42501';
  END IF;
  RETURN uid;
END $$;

CREATE FUNCTION growth.require_admin()
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  RETURN auth.uid();
END $$;

-- Server-side gate: enabled, not killed, role allowed, and the user falls inside rollout_percent
-- (stable per user, so the same person always gets the same answer). min_app_version is client-side.
CREATE FUNCTION growth.flag_on_for(f growth.feature_flags, p_user uuid, p_role text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT f.enabled AND NOT f.kill_switch AND p_role = ANY (f.allowed_roles)
     AND (f.rollout_percent >= 100 OR (p_user IS NOT NULL AND
          mod(abs(hashtext(f.key || ':' || p_user::text))::bigint, 100) < f.rollout_percent))
$$;

CREATE FUNCTION growth.flag_on(p_key text, p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((SELECT growth.flag_on_for(f, p_user, growth.role_of(p_user)) FROM growth.feature_flags f WHERE f.key = p_key), false)
$$;

CREATE FUNCTION growth.require_flag(p_key text, p_user uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT growth.flag_on(p_key, p_user) THEN
    RAISE EXCEPTION 'feature_off:%', p_key USING ERRCODE = '42501';
  END IF;
END $$;

CREATE FUNCTION growth.require_reason(p_reason text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
BEGIN
  IF p_reason IS NULL OR length(btrim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023';
  END IF;
  RETURN btrim(p_reason);
END $$;

CREATE FUNCTION growth.audit(p_actor uuid, p_action text, p_target text, p_reason text, p_details jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO growth.audit_log(actor_id, action, target, reason, details) VALUES (p_actor, p_action, p_target, p_reason, COALESCE(p_details, '{}'::jsonb))
$$;

-- ---------------------------------------------------------------------------
-- Public RPCs: feature flags
-- ---------------------------------------------------------------------------
-- enabled = final server answer for this user; min_app_version is for the app to compare.
CREATE FUNCTION public.v3_feature_flags()
RETURNS TABLE(key text, enabled boolean, min_app_version text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor(); r text := growth.role_of(uid);
BEGIN
  RETURN QUERY SELECT f.key, growth.flag_on_for(f, uid, r), f.min_app_version FROM growth.feature_flags f ORDER BY f.key;
END $$;

CREATE FUNCTION public.v3_admin_feature_flags()
RETURNS TABLE(key text, enabled boolean, rollout_percent integer, allowed_roles text[], min_app_version text, kill_switch boolean,
              description text, locked_off boolean, updated_by uuid, updated_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM growth.require_admin();
  RETURN QUERY SELECT f.key, f.enabled, f.rollout_percent, f.allowed_roles, f.min_app_version, f.kill_switch,
                      f.description, f.locked_off, f.updated_by, f.updated_at FROM growth.feature_flags f ORDER BY f.key;
END $$;

-- Full flag edit for the admin panel. NULL keeps the current value. Kill switch can always be set.
CREATE FUNCTION public.v3_admin_configure_feature_flag(p_key text, p_enabled boolean, p_rollout_percent integer,
  p_allowed_roles text[], p_min_app_version text, p_kill_switch boolean, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin(); why text := growth.require_reason(p_reason); f growth.feature_flags; n growth.feature_flags;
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

CREATE FUNCTION public.v3_admin_set_feature_flag(p_key text, p_enabled boolean, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin(); why text := growth.require_reason(p_reason); f growth.feature_flags;
BEGIN
  SELECT * INTO f FROM growth.feature_flags WHERE key = p_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_flag' USING ERRCODE = '22023'; END IF;
  IF p_enabled AND f.locked_off THEN RAISE EXCEPTION 'flag_locked_off' USING ERRCODE = '42501'; END IF;
  UPDATE growth.feature_flags SET enabled = p_enabled, updated_by = admin_id, updated_at = now() WHERE key = p_key;
  PERFORM growth.audit(admin_id, 'feature_flag.set', p_key, why, jsonb_build_object('from', f.enabled, 'to', p_enabled));
END $$;

-- ---------------------------------------------------------------------------
-- Public RPCs: categories
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.v3_service_categories()
RETURNS TABLE(id text, label_bn text, label_en text, description_bn text, sort_order integer, scheduled_only boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM growth.actor();
  RETURN QUERY SELECT c.id, c.label_bn, c.label_en, c.description_bn, c.sort_order, c.scheduled_only
    FROM growth.service_categories c WHERE c.active ORDER BY c.sort_order;
END $$;

CREATE FUNCTION public.v3_admin_set_category_active(p_id text, p_active boolean, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin(); why text := growth.require_reason(p_reason);
BEGIN
  UPDATE growth.service_categories SET active = p_active, updated_at = now() WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_category' USING ERRCODE = '22023'; END IF;
  PERFORM growth.audit(admin_id, 'category.set_active', p_id, why, jsonb_build_object('active', p_active));
END $$;

-- Listener replaces their own category list (1 to 5 active categories, optional primary among them).
CREATE FUNCTION public.v3_set_my_categories(p_category_ids text[], p_primary text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor(); ids text[];
BEGIN
  IF growth.role_of(uid) <> 'b' THEN RAISE EXCEPTION 'listener_only' USING ERRCODE = '42501'; END IF;
  PERFORM growth.require_flag('categories.listener_profile_tags', uid);
  SELECT array_agg(DISTINCT x) INTO ids FROM unnest(COALESCE(p_category_ids, '{}')) x;
  IF ids IS NULL OR cardinality(ids) < 1 OR cardinality(ids) > 5 THEN
    RAISE EXCEPTION 'category_count_1_to_5' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(ids) x WHERE NOT EXISTS (SELECT 1 FROM growth.service_categories c WHERE c.id = x AND c.active)) THEN
    RAISE EXCEPTION 'unknown_or_inactive_category' USING ERRCODE = '22023';
  END IF;
  IF p_primary IS NOT NULL AND NOT (p_primary = ANY (ids)) THEN
    RAISE EXCEPTION 'primary_not_selected' USING ERRCODE = '22023';
  END IF;
  DELETE FROM growth.listener_categories WHERE listener_id = uid;
  INSERT INTO growth.listener_categories(listener_id, category_id, is_primary)
    SELECT uid, x, x = p_primary FROM unnest(ids) x;
END $$;

CREATE FUNCTION public.v3_my_categories()
RETURNS TABLE(category_id text, is_primary boolean) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor();
BEGIN
  RETURN QUERY SELECT lc.category_id, lc.is_primary FROM growth.listener_categories lc WHERE lc.listener_id = uid ORDER BY lc.is_primary DESC, lc.category_id;
END $$;

-- Category tags for listeners a guest is looking at (ids come from online_listeners_by_media).
CREATE FUNCTION public.v3_listener_tags(p_listener_ids uuid[])
RETURNS TABLE(listener_id uuid, category_ids text[], primary_category_id text, level_code text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor(); show_badges boolean;
BEGIN
  PERFORM growth.require_flag('categories.guest_discovery_filter', uid);
  IF cardinality(COALESCE(p_listener_ids, '{}')) > 200 THEN RAISE EXCEPTION 'too_many_ids' USING ERRCODE = '22023'; END IF;
  show_badges := growth.flag_on('achievements.listener_tiers', uid);
  RETURN QUERY
    SELECT p.id,
           COALESCE((SELECT array_agg(lc.category_id ORDER BY lc.is_primary DESC, lc.category_id)
                       FROM growth.listener_categories lc JOIN growth.service_categories c ON c.id = lc.category_id AND c.active
                      WHERE lc.listener_id = p.id), '{}'),
           (SELECT lc.category_id FROM growth.listener_categories lc WHERE lc.listener_id = p.id AND lc.is_primary),
           CASE WHEN show_badges THEN (SELECT ll.level_code FROM growth.listener_levels ll WHERE ll.listener_id = p.id) END
      FROM public.profiles p
     WHERE p.id = ANY (p_listener_ids) AND p.role = 'b' AND NOT support_private.is_blocked(p.id);
END $$;

-- Guest tags the topic of their own pending/active instant session. Display only.
CREATE FUNCTION public.v3_set_session_topic(p_dispatch_id uuid, p_category_id text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor();
BEGIN
  PERFORM growth.require_flag('categories.guest_discovery_filter', uid);
  IF NOT EXISTS (SELECT 1 FROM public.cash_dispatches d WHERE d.id = p_dispatch_id AND d.caller_id = uid AND d.closed_at IS NULL) THEN
    RAISE EXCEPTION 'dispatch_not_found' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM growth.service_categories c WHERE c.id = p_category_id AND c.active AND NOT c.scheduled_only) THEN
    RAISE EXCEPTION 'unknown_or_inactive_category' USING ERRCODE = '22023';
  END IF;
  INSERT INTO growth.session_topics(dispatch_id, guest_id, category_id) VALUES (p_dispatch_id, uid, p_category_id)
    ON CONFLICT (dispatch_id) DO NOTHING;
END $$;

-- Either side of a dispatch can read its topic (listener sees it on the incoming screen).
CREATE FUNCTION public.v3_session_topic(p_dispatch_id uuid)
RETURNS TABLE(category_id text, label_bn text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor();
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.cash_dispatches d WHERE d.id = p_dispatch_id AND (d.caller_id = uid OR d.listener_id = uid)
    UNION ALL
    SELECT 1 FROM public.cash_offers o WHERE o.dispatch_id = p_dispatch_id AND o.listener_id = uid
  ) THEN
    RETURN;
  END IF;
  RETURN QUERY SELECT t.category_id, c.label_bn FROM growth.session_topics t JOIN growth.service_categories c ON c.id = t.category_id WHERE t.dispatch_id = p_dispatch_id;
END $$;

-- ---------------------------------------------------------------------------
-- Public RPCs: policy and consent
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.v3_current_policies()
RETURNS TABLE(doc text, version integer, title_bn text, body_bn text, accepted boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor(); r text := growth.role_of(uid);
BEGIN
  RETURN QUERY
    SELECT d.doc, d.version, d.title_bn, d.body_bn,
           EXISTS (SELECT 1 FROM growth.policy_consents pc WHERE pc.user_id = uid AND pc.doc = d.doc AND pc.version = d.version)
      FROM growth.policy_documents d
     WHERE d.published_at IS NOT NULL AND (r = 'admin' OR r = ANY (d.audience))
       AND d.version = (SELECT max(d2.version) FROM growth.policy_documents d2 WHERE d2.doc = d.doc AND d2.published_at IS NOT NULL)
     ORDER BY d.doc;
END $$;

CREATE FUNCTION public.v3_accept_policy(p_doc text, p_version integer, p_age_confirmed boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor();
BEGIN
  IF p_age_confirmed IS NOT TRUE THEN RAISE EXCEPTION 'age_18_required' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM growth.policy_documents d WHERE d.doc = p_doc AND d.version = p_version AND d.published_at IS NOT NULL) THEN
    RAISE EXCEPTION 'unknown_policy' USING ERRCODE = '22023';
  END IF;
  INSERT INTO growth.policy_consents(user_id, doc, version, age_confirmed) VALUES (uid, p_doc, p_version, true)
    ON CONFLICT DO NOTHING;
END $$;

-- Admin drafts a new version; publishing is a separate step (legal review in between).
CREATE FUNCTION public.v3_admin_save_policy(p_doc text, p_title_bn text, p_body_bn text, p_audience text[], p_reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin(); why text := growth.require_reason(p_reason); v integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('growth.policy:' || p_doc));
  SELECT COALESCE(max(version), 0) + 1 INTO v FROM growth.policy_documents WHERE doc = p_doc;
  INSERT INTO growth.policy_documents(doc, version, title_bn, body_bn, audience, created_by)
    VALUES (p_doc, v, btrim(p_title_bn), p_body_bn, COALESCE(p_audience, ARRAY['a','b']), admin_id);
  PERFORM growth.audit(admin_id, 'policy.draft', p_doc || ':' || v, why, '{}'::jsonb);
  RETURN v;
END $$;

CREATE FUNCTION public.v3_admin_publish_policy(p_doc text, p_version integer, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin(); why text := growth.require_reason(p_reason);
BEGIN
  UPDATE growth.policy_documents SET published_at = now() WHERE doc = p_doc AND version = p_version AND published_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_a_draft' USING ERRCODE = '22023'; END IF;
  PERFORM growth.audit(admin_id, 'policy.publish', p_doc || ':' || p_version, why, '{}'::jsonb);
END $$;

-- ---------------------------------------------------------------------------
-- Public RPCs: report category
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.v3_tag_report(p_report_id uuid, p_category text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.reports r WHERE r.id = p_report_id AND r.reporter_id = uid) THEN
    RAISE EXCEPTION 'report_not_found' USING ERRCODE = '42501';
  END IF;
  INSERT INTO growth.report_details(report_id, category) VALUES (p_report_id, p_category)
    ON CONFLICT (report_id) DO NOTHING;
END $$;

-- ---------------------------------------------------------------------------
-- Public RPCs: achievement levels
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.v3_admin_set_listener_level(p_listener_id uuid, p_level_code text, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin(); why text := growth.require_reason(p_reason); old text;
BEGIN
  IF growth.role_of(p_listener_id) IS DISTINCT FROM 'b' THEN RAISE EXCEPTION 'listener_only' USING ERRCODE = '22023'; END IF;
  SELECT level_code INTO old FROM growth.listener_levels WHERE listener_id = p_listener_id;
  INSERT INTO growth.listener_levels(listener_id, level_code, updated_by) VALUES (p_listener_id, p_level_code, admin_id)
    ON CONFLICT (listener_id) DO UPDATE SET level_code = EXCLUDED.level_code, updated_by = EXCLUDED.updated_by, updated_at = now();
  PERFORM growth.audit(admin_id, 'listener_level.set', p_listener_id::text, why, jsonb_build_object('from', old, 'to', p_level_code));
END $$;

-- ---------------------------------------------------------------------------
-- Public RPCs: Opportunity Centre (non-cash)
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.v3_admin_save_task(
  p_id uuid, p_track text, p_title_bn text, p_instructions_bn text, p_verification text, p_proof_kind text,
  p_reward_kind text, p_badge_code text, p_max_participants integer, p_deadline_at timestamptz,
  p_requires_paid_disclosure boolean, p_requires_usage_consent boolean, p_active boolean, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin(); why text := growth.require_reason(p_reason); tid uuid;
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

CREATE FUNCTION public.v3_opportunity_tasks()
RETURNS TABLE(task_id uuid, track text, title_bn text, instructions_bn text, proof_kind text, reward_kind text, badge_code text,
              deadline_at timestamptz, requires_paid_disclosure boolean, requires_usage_consent boolean, spots_left integer,
              my_status text, my_rejection_reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor();
BEGIN
  IF growth.role_of(uid) <> 'b' THEN RAISE EXCEPTION 'listener_only' USING ERRCODE = '42501'; END IF;
  PERFORM growth.require_flag('opportunity.centre_enabled', uid);
  RETURN QUERY
    SELECT t.id, t.track, t.title_bn, t.instructions_bn, t.proof_kind, t.reward_kind, t.badge_code, t.deadline_at,
           t.requires_paid_disclosure, t.requires_usage_consent,
           CASE WHEN t.max_participants IS NULL THEN NULL
                ELSE greatest(0, t.max_participants - (SELECT count(*)::integer FROM growth.task_participations p WHERE p.task_id = t.id)) END,
           mp.status, mp.rejection_reason
      FROM growth.tasks t
      LEFT JOIN growth.task_participations mp ON mp.task_id = t.id AND mp.listener_id = uid
     WHERE (t.active AND (t.deadline_at IS NULL OR t.deadline_at > now())) OR mp.id IS NOT NULL
     ORDER BY t.created_at DESC;
END $$;

CREATE FUNCTION public.v3_start_task(p_task_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor(); t growth.tasks; pid uuid; taken integer;
BEGIN
  IF growth.role_of(uid) <> 'b' THEN RAISE EXCEPTION 'listener_only' USING ERRCODE = '42501'; END IF;
  PERFORM growth.require_flag('opportunity.centre_enabled', uid);
  -- Row lock serialises concurrent starts so max_participants cannot be exceeded.
  SELECT * INTO t FROM growth.tasks WHERE id = p_task_id FOR UPDATE;
  IF NOT FOUND OR NOT t.active OR (t.deadline_at IS NOT NULL AND t.deadline_at <= now()) THEN
    RAISE EXCEPTION 'task_unavailable' USING ERRCODE = '22023';
  END IF;
  SELECT id INTO pid FROM growth.task_participations WHERE task_id = p_task_id AND listener_id = uid;
  IF pid IS NOT NULL THEN RETURN pid; END IF;
  SELECT count(*) INTO taken FROM growth.task_participations WHERE task_id = p_task_id;
  IF t.max_participants IS NOT NULL AND taken >= t.max_participants THEN
    RAISE EXCEPTION 'task_full' USING ERRCODE = '22023';
  END IF;
  INSERT INTO growth.task_participations(task_id, listener_id, status) VALUES (p_task_id, uid, 'started') RETURNING id INTO pid;
  RETURN pid;
END $$;

CREATE FUNCTION public.v3_submit_task(p_task_id uuid, p_proof text, p_usage_consent boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor(); t growth.tasks; p growth.task_participations;
BEGIN
  PERFORM growth.require_flag('opportunity.centre_enabled', uid);
  SELECT * INTO t FROM growth.tasks WHERE id = p_task_id;
  SELECT * INTO p FROM growth.task_participations WHERE task_id = p_task_id AND listener_id = uid FOR UPDATE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'not_started' USING ERRCODE = '22023'; END IF;
  IF p.status NOT IN ('started') THEN RAISE EXCEPTION 'invalid_transition:%->submitted', p.status USING ERRCODE = '22023'; END IF;
  IF t.proof_kind <> 'none' AND (p_proof IS NULL OR length(btrim(p_proof)) < 3) THEN RAISE EXCEPTION 'proof_required' USING ERRCODE = '22023'; END IF;
  IF t.requires_usage_consent AND p_usage_consent IS NOT TRUE THEN RAISE EXCEPTION 'usage_consent_required' USING ERRCODE = '22023'; END IF;
  UPDATE growth.task_participations
     SET status = CASE WHEN t.verification = 'manual' THEN 'under_review' ELSE 'submitted' END,
         proof = NULLIF(btrim(COALESCE(p_proof, '')), ''), usage_consent = COALESCE(p_usage_consent, false), submitted_at = now()
   WHERE id = p.id;
END $$;

CREATE FUNCTION public.v3_appeal_task(p_task_id uuid, p_appeal_text text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor();
BEGIN
  PERFORM growth.require_flag('opportunity.centre_enabled', uid);
  IF p_appeal_text IS NULL OR length(btrim(p_appeal_text)) < 5 THEN RAISE EXCEPTION 'appeal_text_required' USING ERRCODE = '22023'; END IF;
  UPDATE growth.task_participations SET status = 'appealed', appeal_text = btrim(p_appeal_text)
   WHERE task_id = p_task_id AND listener_id = uid AND status = 'rejected';
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_transition:->appealed' USING ERRCODE = '22023'; END IF;
END $$;

CREATE FUNCTION public.v3_admin_task_queue()
RETURNS TABLE(participation_id uuid, task_id uuid, task_title_bn text, listener_id uuid, listener_nickname text, status text,
              proof text, usage_consent boolean, appeal_text text, submitted_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM growth.require_admin();
  RETURN QUERY
    SELECT p.id, t.id, t.title_bn, p.listener_id, pr.nickname, p.status, p.proof, p.usage_consent, p.appeal_text, p.submitted_at
      FROM growth.task_participations p
      JOIN growth.tasks t ON t.id = p.task_id
      LEFT JOIN public.profiles pr ON pr.id = p.listener_id
     WHERE p.status IN ('submitted','under_review','appealed')
     ORDER BY p.submitted_at NULLS LAST;
END $$;

CREATE FUNCTION public.v3_admin_review_task(p_participation_id uuid, p_approve boolean, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin(); why text := growth.require_reason(p_reason); p growth.task_participations;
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
  PERFORM growth.audit(admin_id, CASE WHEN p_approve THEN 'task.approve' ELSE 'task.reject' END, p.id::text, why,
                       jsonb_build_object('task_id', p.task_id, 'listener_id', p.listener_id, 'from', p.status));
END $$;

COMMIT;
