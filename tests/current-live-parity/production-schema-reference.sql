CREATE SCHEMA IF NOT EXISTS support_private;
CREATE SEQUENCE public.admin_verification_log_id_seq;
CREATE SEQUENCE public.cash_ledger_id_seq;
CREATE SEQUENCE support_private.account_action_log_id_seq;
CREATE SEQUENCE support_private.account_suspension_events_id_seq;
CREATE SEQUENCE support_private.agora_configs_id_seq;
CREATE SEQUENCE support_private.cash_rate_history_id_seq;
CREATE TABLE public.admin_verification_log (id bigint NOT NULL, actor_id uuid NOT NULL, user_id uuid NOT NULL, was_verified boolean NOT NULL, is_verified boolean NOT NULL, created_at timestamp with time zone NOT NULL);
CREATE TABLE public.call_requests (id uuid NOT NULL, caller_id uuid NOT NULL, listener_id uuid NOT NULL, status text NOT NULL, created_at timestamp with time zone NOT NULL, media_type text NOT NULL);
CREATE TABLE public.call_signals (id uuid NOT NULL, call_id uuid NOT NULL, sender_id uuid NOT NULL, recipient_id uuid NOT NULL, signal_type text NOT NULL, payload jsonb NOT NULL, created_at timestamp with time zone NOT NULL);
CREATE TABLE public.calls (id uuid NOT NULL, call_request_id uuid, caller_id uuid NOT NULL, listener_id uuid NOT NULL, started_at timestamp with time zone NOT NULL, ended_at timestamp with time zone, duration_minutes integer NOT NULL, total_coins integer NOT NULL, listener_coins integer NOT NULL);
CREATE TABLE public.cash_dispatches (id uuid NOT NULL, caller_id uuid NOT NULL, media text NOT NULL, customer_paisa integer NOT NULL, listener_paisa integer NOT NULL, listener_id uuid, call_id uuid, state text NOT NULL, expires_at timestamp with time zone NOT NULL, accepted_at timestamp with time zone, caller_ready boolean NOT NULL, listener_ready boolean NOT NULL, caller_seen_at timestamp with time zone, listener_seen_at timestamp with time zone, media_at timestamp with time zone, free_seconds integer, stop_at timestamp with time zone, paid_seconds integer, closed_at timestamp with time zone);
CREATE TABLE public.cash_ledger (id bigint NOT NULL, user_id uuid, kind text NOT NULL, paisa bigint NOT NULL, source uuid NOT NULL, note text NOT NULL, created_at timestamp with time zone NOT NULL);
CREATE TABLE public.cash_offers (dispatch_id uuid NOT NULL, listener_id uuid NOT NULL, caller_id uuid NOT NULL, media text NOT NULL, expires_at timestamp with time zone NOT NULL, state text NOT NULL);
CREATE TABLE public.cash_rates (media text NOT NULL, customer_paisa integer NOT NULL, listener_paisa integer NOT NULL);
CREATE TABLE public.cash_requests (id uuid NOT NULL, user_id uuid NOT NULL, kind text NOT NULL, paisa bigint NOT NULL, status text NOT NULL, method text, account text, ref text, due_on date, reviewed_by uuid, reviewed_at timestamp with time zone, created_at timestamp with time zone NOT NULL);
CREATE TABLE public.cash_wallets (user_id uuid NOT NULL, balance_paisa bigint NOT NULL);
CREATE TABLE public.coin_packages (id uuid NOT NULL, name text NOT NULL, coins integer NOT NULL, price_bdt integer NOT NULL, is_active boolean NOT NULL, sort_order integer NOT NULL, created_at timestamp with time zone NOT NULL);
CREATE TABLE public.daily_free_usage (user_id uuid NOT NULL, usage_date date NOT NULL, used_seconds integer NOT NULL, updated_at timestamp with time zone NOT NULL);
CREATE TABLE public.group_announcements (id uuid NOT NULL, audience text NOT NULL, body text NOT NULL, created_at timestamp with time zone NOT NULL);
CREATE TABLE public.listener_work_location (user_id uuid NOT NULL, latitude double precision NOT NULL, longitude double precision NOT NULL, shared_at timestamp with time zone NOT NULL);
CREATE TABLE public.payout_requests (id uuid NOT NULL, user_id uuid NOT NULL, coins integer NOT NULL, method text NOT NULL, account_number text NOT NULL, status text NOT NULL, created_at timestamp with time zone NOT NULL, reserved_transaction_id uuid);
CREATE TABLE public.presence (user_id uuid NOT NULL, is_online boolean NOT NULL, last_seen timestamp with time zone NOT NULL, is_busy boolean NOT NULL, accepts_audio boolean NOT NULL, accepts_video boolean NOT NULL);
CREATE TABLE public.profiles (id uuid NOT NULL, nickname text NOT NULL, phone text NOT NULL, role text NOT NULL, language text NOT NULL, avatar_url text, is_verified boolean NOT NULL, created_at timestamp with time zone NOT NULL);
CREATE TABLE public.reports (id uuid NOT NULL, reporter_id uuid NOT NULL, reported_id uuid NOT NULL, reason text NOT NULL, status text NOT NULL, created_at timestamp with time zone NOT NULL);
CREATE TABLE public.support_messages (id uuid NOT NULL, user_id uuid NOT NULL, sender_id uuid, kind text NOT NULL, body text NOT NULL, source_key text, created_at timestamp with time zone NOT NULL);
CREATE TABLE public.support_threads (user_id uuid NOT NULL, nickname text NOT NULL, blocked boolean NOT NULL, last_message_at timestamp with time zone, admin_incoming_at timestamp with time zone, user_incoming_at timestamp with time zone, admin_seen_at timestamp with time zone, user_seen_at timestamp with time zone, admin_unread boolean, user_unread boolean);
CREATE TABLE public.topup_messages (id uuid NOT NULL, topup_id uuid NOT NULL, sender_id uuid NOT NULL, body text NOT NULL, created_at timestamp with time zone NOT NULL);
CREATE TABLE public.topup_requests (id uuid NOT NULL, user_id uuid NOT NULL, amount_bdt integer NOT NULL, coins integer NOT NULL, method text, sender_number text, transaction_id text, status text NOT NULL, created_at timestamp with time zone NOT NULL, package_id uuid, package_name text);
CREATE TABLE public.transactions (id uuid NOT NULL, user_id uuid NOT NULL, amount integer NOT NULL, type text NOT NULL, description text, created_at timestamp with time zone NOT NULL);
CREATE TABLE public.wallets (user_id uuid NOT NULL, balance integer NOT NULL, total_earned integer NOT NULL, total_spent integer NOT NULL, updated_at timestamp with time zone NOT NULL);
CREATE TABLE support_private.account_action_log (id bigint NOT NULL, user_id uuid NOT NULL, actor_id uuid NOT NULL, blocked boolean NOT NULL, created_at timestamp with time zone NOT NULL);
CREATE TABLE support_private.account_suspension_events (id bigint NOT NULL, user_id uuid NOT NULL, actor_id uuid NOT NULL, suspended boolean NOT NULL, reason text, created_at timestamp with time zone NOT NULL);
CREATE TABLE support_private.agora_configs (id bigint NOT NULL, app_id text, encrypted_certificate text, activated_at timestamp with time zone NOT NULL, activated_by uuid NOT NULL);
CREATE TABLE support_private.call_answer_reservations (dispatch_id uuid NOT NULL, listener_id uuid NOT NULL, token uuid NOT NULL, hold_until timestamp with time zone NOT NULL);
CREATE TABLE support_private.call_media_provider (call_id uuid NOT NULL, agora_config_id bigint);
CREATE TABLE support_private.call_meter (call_id uuid NOT NULL, caller_connected boolean NOT NULL, listener_connected boolean NOT NULL, media_started_at timestamp with time zone, stop_at timestamp with time zone);
CREATE TABLE support_private.cash_bonus_tiers (min_minutes integer NOT NULL, paisa integer NOT NULL);
CREATE TABLE support_private.cash_bonuses (month date NOT NULL, listener_id uuid NOT NULL, amount bigint NOT NULL, paid_seconds bigint NOT NULL, awarded_by uuid NOT NULL, source uuid NOT NULL);
CREATE TABLE support_private.cash_rate_history (id bigint NOT NULL, media text NOT NULL, old_paisa integer NOT NULL, new_paisa integer NOT NULL, actor uuid NOT NULL, created_at timestamp with time zone NOT NULL);
CREATE TABLE support_private.closed_accounts (user_id uuid NOT NULL, previous_ban timestamp with time zone, closure_ban timestamp with time zone NOT NULL, temporary boolean NOT NULL);
CREATE TABLE support_private.group_messages (id uuid NOT NULL, actor_id uuid NOT NULL, audience text NOT NULL, body_hash text NOT NULL, recipient_count integer NOT NULL, created_at timestamp with time zone NOT NULL);
CREATE TABLE support_private.legacy_cash_conversion (user_id uuid NOT NULL, legacy_coins bigint NOT NULL, converted_paisa bigint NOT NULL, source uuid NOT NULL, converted_at timestamp with time zone NOT NULL);
CREATE TABLE support_private.manual_credit_log (request_id uuid NOT NULL, user_id uuid NOT NULL, admin_id uuid NOT NULL, coins integer NOT NULL, reason text NOT NULL, created_at timestamp with time zone NOT NULL);
CREATE TABLE support_private.payout_review_log (payout_id uuid NOT NULL, actor_id uuid NOT NULL, status text NOT NULL, method text NOT NULL, reference text, created_at timestamp with time zone NOT NULL);
CREATE TABLE support_private.push_subscriptions (endpoint text NOT NULL, user_id uuid NOT NULL, session_id uuid NOT NULL, p256dh text NOT NULL, auth_secret text NOT NULL, refreshed_at timestamp with time zone NOT NULL);
ALTER TABLE public.admin_verification_log ADD CONSTRAINT admin_verification_log_pkey PRIMARY KEY (id);
ALTER TABLE public.call_requests ADD CONSTRAINT call_requests_media_type_check CHECK ((media_type = ANY (ARRAY['audio'::text, 'video'::text])));
ALTER TABLE public.call_requests ADD CONSTRAINT call_requests_pkey PRIMARY KEY (id);
ALTER TABLE public.call_requests ADD CONSTRAINT call_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'rejected'::text, 'cancelled'::text, 'expired'::text])));
ALTER TABLE public.call_signals ADD CONSTRAINT call_signals_distinct_parties CHECK ((sender_id <> recipient_id));
ALTER TABLE public.call_signals ADD CONSTRAINT call_signals_pkey PRIMARY KEY (id);
ALTER TABLE public.call_signals ADD CONSTRAINT call_signals_signal_type_check CHECK ((signal_type = ANY (ARRAY['offer'::text, 'answer'::text, 'ice'::text, 'hangup'::text])));
ALTER TABLE public.calls ADD CONSTRAINT calls_pkey PRIMARY KEY (id);
ALTER TABLE public.cash_dispatches ADD CONSTRAINT cash_dispatches_call_id_key UNIQUE (call_id);
ALTER TABLE public.cash_dispatches ADD CONSTRAINT cash_dispatches_pkey PRIMARY KEY (id);
ALTER TABLE public.cash_dispatches ADD CONSTRAINT cash_dispatches_state_check CHECK ((state = ANY (ARRAY['ringing'::text, 'connected'::text, 'closed'::text])));
ALTER TABLE public.cash_ledger ADD CONSTRAINT cash_ledger_kind_check CHECK ((kind = ANY (ARRAY['deposit'::text, 'charge'::text, 'earning'::text, 'platform'::text, 'adjustment'::text, 'withdrawal'::text, 'refund'::text, 'bonus'::text])));
ALTER TABLE public.cash_ledger ADD CONSTRAINT cash_ledger_kind_source_key UNIQUE (kind, source);
ALTER TABLE public.cash_ledger ADD CONSTRAINT cash_ledger_paisa_check CHECK ((paisa <> 0));
ALTER TABLE public.cash_ledger ADD CONSTRAINT cash_ledger_pkey PRIMARY KEY (id);
ALTER TABLE public.cash_offers ADD CONSTRAINT cash_offers_pkey PRIMARY KEY (dispatch_id, listener_id);
ALTER TABLE public.cash_offers ADD CONSTRAINT cash_offers_state_check CHECK ((state = ANY (ARRAY['ringing'::text, 'closed'::text])));
ALTER TABLE public.cash_rates ADD CONSTRAINT cash_rates_check CHECK (((listener_paisa > 0) AND (listener_paisa <= customer_paisa)));
ALTER TABLE public.cash_rates ADD CONSTRAINT cash_rates_customer_paisa_check CHECK (((customer_paisa >= 1) AND (customer_paisa <= 100000000)));
ALTER TABLE public.cash_rates ADD CONSTRAINT cash_rates_media_check CHECK ((media = ANY (ARRAY['audio'::text, 'video'::text])));
ALTER TABLE public.cash_rates ADD CONSTRAINT cash_rates_pkey PRIMARY KEY (media);
ALTER TABLE public.cash_requests ADD CONSTRAINT cash_requests_kind_check CHECK ((kind = ANY (ARRAY['deposit'::text, 'withdrawal'::text])));
ALTER TABLE public.cash_requests ADD CONSTRAINT cash_requests_kind_method_ref_key UNIQUE (kind, method, ref);
ALTER TABLE public.cash_requests ADD CONSTRAINT cash_requests_method_check CHECK ((method = ANY (ARRAY['bkash'::text, 'nagad'::text, 'rocket'::text])));
ALTER TABLE public.cash_requests ADD CONSTRAINT cash_requests_paisa_check CHECK (((paisa >= 1) AND (paisa <= 100000000)));
ALTER TABLE public.cash_requests ADD CONSTRAINT cash_requests_pkey PRIMARY KEY (id);
ALTER TABLE public.cash_requests ADD CONSTRAINT cash_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'paid'::text, 'rejected'::text])));
ALTER TABLE public.cash_wallets ADD CONSTRAINT cash_wallets_balance_paisa_check CHECK ((balance_paisa >= 0));
ALTER TABLE public.cash_wallets ADD CONSTRAINT cash_wallets_pkey PRIMARY KEY (user_id);
ALTER TABLE public.coin_packages ADD CONSTRAINT coin_packages_pkey PRIMARY KEY (id);
ALTER TABLE public.daily_free_usage ADD CONSTRAINT daily_free_usage_pkey PRIMARY KEY (user_id, usage_date);
ALTER TABLE public.daily_free_usage ADD CONSTRAINT daily_free_usage_used_seconds_check CHECK (((used_seconds >= 0) AND (used_seconds <= 60)));
ALTER TABLE public.group_announcements ADD CONSTRAINT group_announcements_audience_check CHECK ((audience = ANY (ARRAY['a'::text, 'b'::text])));
ALTER TABLE public.group_announcements ADD CONSTRAINT group_announcements_body_check CHECK (((char_length(btrim(body)) >= 1) AND (char_length(btrim(body)) <= 2000)));
ALTER TABLE public.group_announcements ADD CONSTRAINT group_announcements_pkey PRIMARY KEY (id);
ALTER TABLE public.listener_work_location ADD CONSTRAINT listener_work_location_latitude_check CHECK (((latitude >= ('-90'::integer)::double precision) AND (latitude <= (90)::double precision)));
ALTER TABLE public.listener_work_location ADD CONSTRAINT listener_work_location_longitude_check CHECK (((longitude >= ('-180'::integer)::double precision) AND (longitude <= (180)::double precision)));
ALTER TABLE public.listener_work_location ADD CONSTRAINT listener_work_location_pkey PRIMARY KEY (user_id);
ALTER TABLE public.payout_requests ADD CONSTRAINT payout_requests_coins_check CHECK ((coins > 0));
ALTER TABLE public.payout_requests ADD CONSTRAINT payout_requests_pkey PRIMARY KEY (id);
ALTER TABLE public.payout_requests ADD CONSTRAINT payout_requests_reserved_transaction_id_key UNIQUE (reserved_transaction_id);
ALTER TABLE public.payout_requests ADD CONSTRAINT payout_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'paid'::text])));
ALTER TABLE public.presence ADD CONSTRAINT presence_pkey PRIMARY KEY (user_id);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK ((role = ANY (ARRAY['a'::text, 'b'::text, 'admin'::text])));
ALTER TABLE public.reports ADD CONSTRAINT reports_pkey PRIMARY KEY (id);
ALTER TABLE public.reports ADD CONSTRAINT reports_status_check CHECK ((status = ANY (ARRAY['open'::text, 'resolved'::text, 'dismissed'::text])));
ALTER TABLE public.support_messages ADD CONSTRAINT support_messages_body_check CHECK (((length(btrim(body)) >= 1) AND (length(btrim(body)) <= 1000)));
ALTER TABLE public.support_messages ADD CONSTRAINT support_messages_kind_check CHECK ((kind = ANY (ARRAY['message'::text, 'payment'::text, 'withdrawal'::text, 'report'::text])));
ALTER TABLE public.support_messages ADD CONSTRAINT support_messages_pkey PRIMARY KEY (id);
ALTER TABLE public.support_messages ADD CONSTRAINT support_messages_source_key_key UNIQUE (source_key);
ALTER TABLE public.support_threads ADD CONSTRAINT support_threads_pkey PRIMARY KEY (user_id);
ALTER TABLE public.topup_messages ADD CONSTRAINT topup_messages_body_check CHECK (((length(TRIM(BOTH FROM body)) >= 1) AND (length(TRIM(BOTH FROM body)) <= 1000)));
ALTER TABLE public.topup_messages ADD CONSTRAINT topup_messages_pkey PRIMARY KEY (id);
ALTER TABLE public.topup_requests ADD CONSTRAINT topup_requests_amount_bdt_check CHECK ((amount_bdt > 0));
ALTER TABLE public.topup_requests ADD CONSTRAINT topup_requests_coins_check CHECK ((coins > 0));
ALTER TABLE public.topup_requests ADD CONSTRAINT topup_requests_method_check CHECK ((method = ANY (ARRAY['bkash'::text, 'nagad'::text, 'rocket'::text])));
ALTER TABLE public.topup_requests ADD CONSTRAINT topup_requests_pkey PRIMARY KEY (id);
ALTER TABLE public.topup_requests ADD CONSTRAINT topup_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])));
ALTER TABLE public.transactions ADD CONSTRAINT transactions_pkey PRIMARY KEY (id);
ALTER TABLE public.transactions ADD CONSTRAINT transactions_type_check CHECK ((type = ANY (ARRAY['purchase'::text, 'spend'::text, 'earning'::text, 'payout'::text, 'bonus'::text, 'refund'::text])));
ALTER TABLE public.wallets ADD CONSTRAINT wallets_balance_check CHECK ((balance >= 0));
ALTER TABLE public.wallets ADD CONSTRAINT wallets_pkey PRIMARY KEY (user_id);
ALTER TABLE support_private.account_action_log ADD CONSTRAINT account_action_log_pkey PRIMARY KEY (id);
ALTER TABLE support_private.account_suspension_events ADD CONSTRAINT account_suspension_events_pkey PRIMARY KEY (id);
ALTER TABLE support_private.agora_configs ADD CONSTRAINT agora_configs_app_id_check CHECK ((app_id ~ '^[a-f0-9]{32}$'::text));
ALTER TABLE support_private.agora_configs ADD CONSTRAINT agora_configs_check CHECK (((app_id IS NULL) = (encrypted_certificate IS NULL)));
ALTER TABLE support_private.agora_configs ADD CONSTRAINT agora_configs_encrypted_certificate_check CHECK (((length(encrypted_certificate) >= 40) AND (length(encrypted_certificate) <= 256)));
ALTER TABLE support_private.agora_configs ADD CONSTRAINT agora_configs_pkey PRIMARY KEY (id);
ALTER TABLE support_private.call_answer_reservations ADD CONSTRAINT call_answer_reservations_pkey PRIMARY KEY (dispatch_id);
ALTER TABLE support_private.call_media_provider ADD CONSTRAINT call_media_provider_pkey PRIMARY KEY (call_id);
ALTER TABLE support_private.call_meter ADD CONSTRAINT call_meter_pkey PRIMARY KEY (call_id);
ALTER TABLE support_private.cash_bonus_tiers ADD CONSTRAINT cash_bonus_tiers_min_minutes_check CHECK (((min_minutes >= 1) AND (min_minutes <= 46080)));
ALTER TABLE support_private.cash_bonus_tiers ADD CONSTRAINT cash_bonus_tiers_paisa_check CHECK (((paisa >= 1) AND (paisa <= 100000000)));
ALTER TABLE support_private.cash_bonus_tiers ADD CONSTRAINT cash_bonus_tiers_pkey PRIMARY KEY (min_minutes);
ALTER TABLE support_private.cash_bonuses ADD CONSTRAINT cash_bonuses_pkey PRIMARY KEY (month, listener_id);
ALTER TABLE support_private.cash_bonuses ADD CONSTRAINT cash_bonuses_source_key UNIQUE (source);
ALTER TABLE support_private.cash_rate_history ADD CONSTRAINT cash_rate_history_pkey PRIMARY KEY (id);
ALTER TABLE support_private.closed_accounts ADD CONSTRAINT closed_accounts_pkey PRIMARY KEY (user_id);
ALTER TABLE support_private.group_messages ADD CONSTRAINT group_messages_audience_check CHECK ((audience = ANY (ARRAY['a'::text, 'b'::text])));
ALTER TABLE support_private.group_messages ADD CONSTRAINT group_messages_pkey PRIMARY KEY (id);
ALTER TABLE support_private.legacy_cash_conversion ADD CONSTRAINT legacy_cash_conversion_check CHECK ((converted_paisa = (legacy_coins * 100)));
ALTER TABLE support_private.legacy_cash_conversion ADD CONSTRAINT legacy_cash_conversion_legacy_coins_check CHECK ((legacy_coins > 0));
ALTER TABLE support_private.legacy_cash_conversion ADD CONSTRAINT legacy_cash_conversion_pkey PRIMARY KEY (user_id);
ALTER TABLE support_private.legacy_cash_conversion ADD CONSTRAINT legacy_cash_conversion_source_key UNIQUE (source);
ALTER TABLE support_private.manual_credit_log ADD CONSTRAINT manual_credit_log_coins_check CHECK ((coins > 0));
ALTER TABLE support_private.manual_credit_log ADD CONSTRAINT manual_credit_log_pkey PRIMARY KEY (request_id);
ALTER TABLE support_private.payout_review_log ADD CONSTRAINT payout_review_log_method_reference_key UNIQUE (method, reference);
ALTER TABLE support_private.payout_review_log ADD CONSTRAINT payout_review_log_pkey PRIMARY KEY (payout_id);
ALTER TABLE support_private.payout_review_log ADD CONSTRAINT payout_review_log_status_check CHECK ((status = ANY (ARRAY['paid'::text, 'rejected'::text])));
ALTER TABLE support_private.push_subscriptions ADD CONSTRAINT push_subscriptions_auth_secret_check CHECK (((length(auth_secret) >= 20) AND (length(auth_secret) <= 32)));
ALTER TABLE support_private.push_subscriptions ADD CONSTRAINT push_subscriptions_endpoint_check CHECK ((length(endpoint) <= 2048));
ALTER TABLE support_private.push_subscriptions ADD CONSTRAINT push_subscriptions_p256dh_check CHECK (((length(p256dh) >= 80) AND (length(p256dh) <= 100)));
ALTER TABLE support_private.push_subscriptions ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (endpoint);
ALTER TABLE public.call_requests ADD CONSTRAINT call_requests_caller_id_fkey FOREIGN KEY (caller_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.call_requests ADD CONSTRAINT call_requests_listener_id_fkey FOREIGN KEY (listener_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.call_signals ADD CONSTRAINT call_signals_call_id_fkey FOREIGN KEY (call_id) REFERENCES calls(id) ON DELETE CASCADE;
ALTER TABLE public.call_signals ADD CONSTRAINT call_signals_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.call_signals ADD CONSTRAINT call_signals_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.calls ADD CONSTRAINT calls_call_request_id_fkey FOREIGN KEY (call_request_id) REFERENCES call_requests(id) ON DELETE SET NULL;
ALTER TABLE public.calls ADD CONSTRAINT calls_caller_id_fkey FOREIGN KEY (caller_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.calls ADD CONSTRAINT calls_listener_id_fkey FOREIGN KEY (listener_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.cash_dispatches ADD CONSTRAINT cash_dispatches_call_id_fkey FOREIGN KEY (call_id) REFERENCES calls(id);
ALTER TABLE public.cash_dispatches ADD CONSTRAINT cash_dispatches_caller_id_fkey FOREIGN KEY (caller_id) REFERENCES profiles(id);
ALTER TABLE public.cash_dispatches ADD CONSTRAINT cash_dispatches_listener_id_fkey FOREIGN KEY (listener_id) REFERENCES profiles(id);
ALTER TABLE public.cash_dispatches ADD CONSTRAINT cash_dispatches_media_fkey FOREIGN KEY (media) REFERENCES cash_rates(media);
ALTER TABLE public.cash_ledger ADD CONSTRAINT cash_ledger_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id);
ALTER TABLE public.cash_offers ADD CONSTRAINT cash_offers_caller_id_fkey FOREIGN KEY (caller_id) REFERENCES profiles(id);
ALTER TABLE public.cash_offers ADD CONSTRAINT cash_offers_dispatch_id_fkey FOREIGN KEY (dispatch_id) REFERENCES cash_dispatches(id);
ALTER TABLE public.cash_offers ADD CONSTRAINT cash_offers_listener_id_fkey FOREIGN KEY (listener_id) REFERENCES profiles(id);
ALTER TABLE public.cash_requests ADD CONSTRAINT cash_requests_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES profiles(id);
ALTER TABLE public.cash_requests ADD CONSTRAINT cash_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id);
ALTER TABLE public.cash_wallets ADD CONSTRAINT cash_wallets_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id);
ALTER TABLE public.daily_free_usage ADD CONSTRAINT daily_free_usage_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.listener_work_location ADD CONSTRAINT listener_work_location_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id);
ALTER TABLE public.payout_requests ADD CONSTRAINT payout_requests_reserved_transaction_id_fkey FOREIGN KEY (reserved_transaction_id) REFERENCES transactions(id);
ALTER TABLE public.payout_requests ADD CONSTRAINT payout_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.presence ADD CONSTRAINT presence_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.reports ADD CONSTRAINT reports_reported_id_fkey FOREIGN KEY (reported_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.reports ADD CONSTRAINT reports_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.support_messages ADD CONSTRAINT support_messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES profiles(id) ON DELETE SET NULL;
ALTER TABLE public.support_messages ADD CONSTRAINT support_messages_user_id_fkey FOREIGN KEY (user_id) REFERENCES support_threads(user_id) ON DELETE CASCADE;
ALTER TABLE public.support_threads ADD CONSTRAINT support_threads_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
ALTER TABLE public.topup_messages ADD CONSTRAINT topup_messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.topup_messages ADD CONSTRAINT topup_messages_topup_id_fkey FOREIGN KEY (topup_id) REFERENCES topup_requests(id) ON DELETE CASCADE;
ALTER TABLE public.topup_requests ADD CONSTRAINT topup_requests_package_id_fkey FOREIGN KEY (package_id) REFERENCES coin_packages(id) ON DELETE SET NULL;
ALTER TABLE public.topup_requests ADD CONSTRAINT topup_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.transactions ADD CONSTRAINT transactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.wallets ADD CONSTRAINT wallets_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE support_private.call_media_provider ADD CONSTRAINT call_media_provider_agora_config_id_fkey FOREIGN KEY (agora_config_id) REFERENCES support_private.agora_configs(id);
ALTER TABLE support_private.call_media_provider ADD CONSTRAINT call_media_provider_call_id_fkey FOREIGN KEY (call_id) REFERENCES calls(id);
ALTER TABLE support_private.call_meter ADD CONSTRAINT call_meter_call_id_fkey FOREIGN KEY (call_id) REFERENCES calls(id) ON DELETE CASCADE;
ALTER TABLE support_private.cash_bonuses ADD CONSTRAINT cash_bonuses_awarded_by_fkey FOREIGN KEY (awarded_by) REFERENCES profiles(id);
ALTER TABLE support_private.cash_bonuses ADD CONSTRAINT cash_bonuses_listener_id_fkey FOREIGN KEY (listener_id) REFERENCES profiles(id);
ALTER TABLE support_private.closed_accounts ADD CONSTRAINT closed_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id);
ALTER TABLE support_private.legacy_cash_conversion ADD CONSTRAINT legacy_cash_conversion_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id);
ALTER TABLE support_private.payout_review_log ADD CONSTRAINT payout_review_log_payout_id_fkey FOREIGN KEY (payout_id) REFERENCES payout_requests(id);
CREATE OR REPLACE FUNCTION public.admin_account_closed(p_user uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  RETURN EXISTS (SELECT 1 FROM support_private.closed_accounts WHERE user_id = p_user);
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_activity_report()
 RETURNS TABLE(event text, target text, actor uuid, occurred_at timestamp with time zone, amount_paisa bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT activity.event, activity.target, activity.actor, activity.occurred_at, activity.amount_paisa
    FROM (
      SELECT CASE WHEN a.blocked THEN 'block' ELSE 'unblock' END AS event,
        a.user_id::text AS target, a.actor_id AS actor, a.created_at AS occurred_at, NULL::bigint AS amount_paisa
      FROM support_private.account_action_log a
      UNION ALL
      SELECT 'rate', r.media, r.actor, r.created_at, r.new_paisa::bigint
      FROM support_private.cash_rate_history r
      UNION ALL
      SELECT c.kind || '_' || c.status, c.user_id::text, c.reviewed_by, c.reviewed_at, c.paisa
      FROM public.cash_requests c WHERE c.reviewed_by IS NOT NULL AND c.reviewed_at IS NOT NULL
    ) activity
    ORDER BY activity.occurred_at DESC, activity.event, activity.target
    LIMIT 50;
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_adjust_cash(p_id uuid, p_user uuid, p_paisa bigint, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  note text := coalesce(nullif(btrim(p_reason), ''), 'অ্যাডমিনের সরাসরি জমা');
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user AND role = 'a') THEN
    RAISE EXCEPTION 'Direct deposits are only available for Group A';
  END IF;
  IF p_id IS NULL OR p_paisa IS NULL OR p_paisa NOT BETWEEN 1 AND 100000000 OR char_length(note) > 200 THEN
    RAISE EXCEPTION 'Invalid direct deposit';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  IF EXISTS (
    SELECT 1 FROM public.cash_ledger
    WHERE source = p_id AND kind = 'adjustment' AND user_id = p_user AND paisa = p_paisa
  ) THEN
    RETURN;
  END IF;

  PERFORM support_private.cash_post(
    p_user, 'adjustment', p_paisa, p_id, note || ' · ' || auth.uid()::text
  );
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_agora_settings(p_app_id text DEFAULT NULL::text, p_encrypted text DEFAULT NULL::text, p_disable boolean DEFAULT false)
 RETURNS TABLE(app_id text, activated_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF p_disable THEN
    INSERT INTO support_private.agora_configs(app_id, encrypted_certificate, activated_by)
      VALUES (NULL, NULL, auth.uid());
  ELSIF p_app_id IS NOT NULL THEN
    INSERT INTO support_private.agora_configs(app_id, encrypted_certificate, activated_by)
      VALUES (p_app_id, p_encrypted, auth.uid());
  END IF;
  RETURN QUERY SELECT c.app_id, c.activated_at FROM support_private.agora_configs c ORDER BY c.id DESC LIMIT 1;
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_cash_bonus_round(p_month date, p_award boolean DEFAULT false)
 RETURNS TABLE(user_id uuid, nickname text, paid_seconds bigint, bonus_paisa bigint, awarded boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE entry record;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
  IF p_month IS NULL OR extract(day FROM p_month)<>1 OR p_month>=date_trunc('month',now() AT TIME ZONE 'Asia/Dhaka')::date THEN
    RAISE EXCEPTION 'Select a completed month';
  END IF;
  IF p_award THEN PERFORM pg_advisory_xact_lock(hashtextextended(p_month::text,2)); END IF;
  FOR entry IN
    WITH month_activity AS (
      SELECT session.listener_id,sum(session.paid_seconds)::bigint AS seconds
      FROM public.cash_dispatches session
      WHERE session.closed_at>=p_month::timestamp AT TIME ZONE 'Asia/Dhaka'
        AND session.closed_at<(p_month+interval '1 month') AT TIME ZONE 'Asia/Dhaka' AND session.paid_seconds>0
      GROUP BY session.listener_id
    )
    SELECT a.listener_id AS listener,p.nickname AS name,a.seconds,
      b.source,b.amount AS recorded,t.paisa AS tier
    FROM month_activity a JOIN public.profiles p ON p.id=a.listener_id
    LEFT JOIN support_private.cash_bonuses b ON b.month=p_month AND b.listener_id=a.listener_id
    LEFT JOIN LATERAL (
      SELECT paisa FROM support_private.cash_bonus_tiers WHERE min_minutes<=a.seconds/60
      ORDER BY min_minutes DESC LIMIT 1
    ) t ON true
    ORDER BY a.seconds DESC,a.listener_id
  LOOP
    user_id:=entry.listener; nickname:=entry.name; paid_seconds:=entry.seconds;
    bonus_paisa:=coalesce(entry.recorded,entry.tier,0); awarded:=entry.source IS NOT NULL;
    IF p_award AND NOT awarded AND bonus_paisa>0 THEN
      INSERT INTO support_private.cash_bonuses(month,listener_id,amount,paid_seconds,awarded_by)
        VALUES(p_month,user_id,bonus_paisa,paid_seconds,auth.uid()) RETURNING source INTO entry.source;
      PERFORM support_private.cash_post(user_id,'bonus',bonus_paisa,entry.source,'মাসিক উপহার '||p_month::text);
      awarded:=true;
    END IF;
    RETURN NEXT;
  END LOOP;
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_cash_bonus_tiers()
 RETURNS TABLE(min_minutes integer, paisa integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT t.min_minutes,t.paisa FROM support_private.cash_bonus_tiers t ORDER BY t.min_minutes;
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_cash_requests(p_kind text, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, user_id uuid, nickname text, paisa bigint, status text, method text, account text, ref text, due_on date, created_at timestamp with time zone, total bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT r.id,r.user_id,p.nickname,r.paisa,r.status,r.method,r.account,r.ref,r.due_on,r.created_at,count(*) OVER()
    FROM public.cash_requests r JOIN public.profiles p ON p.id=r.user_id
    WHERE r.kind=p_kind ORDER BY (r.status='pending') DESC,r.created_at DESC,r.id
    LIMIT 25 OFFSET greatest(coalesce(p_offset,0),0);
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_cash_set_bonus_tier(p_minutes integer, p_paisa integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
  IF p_paisa=0 THEN
    DELETE FROM support_private.cash_bonus_tiers WHERE min_minutes=p_minutes;
  ELSE
    INSERT INTO support_private.cash_bonus_tiers VALUES(p_minutes,p_paisa)
      ON CONFLICT(min_minutes) DO UPDATE SET paisa=excluded.paisa;
  END IF;
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_cash_summary()
 RETURNS TABLE(kind text, paisa bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT l.kind,sum(l.paisa)::bigint FROM public.cash_ledger l
    WHERE l.created_at>=date_trunc('month',now() AT TIME ZONE 'Asia/Dhaka') AT TIME ZONE 'Asia/Dhaka' GROUP BY l.kind
    UNION ALL SELECT 'paid',coalesce(sum(r.paisa),0)::bigint FROM public.cash_requests r
      WHERE r.status='paid' AND r.reviewed_at>=date_trunc('month',now() AT TIME ZONE 'Asia/Dhaka') AT TIME ZONE 'Asia/Dhaka';
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_cash_summary_range(p_from date, p_to date)
 RETURNS TABLE(kind text, paisa bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Dhaka')::date;
  v_start timestamptz;
  v_end timestamptz;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_from < DATE '2020-01-01' OR p_to > v_today
    OR p_from > p_to OR p_to - p_from + 1 > 366 THEN
    RAISE EXCEPTION 'Invalid date range' USING ERRCODE='22023';
  END IF;
  v_start := p_from::timestamp AT TIME ZONE 'Asia/Dhaka';
  v_end := (p_to + 1)::timestamp AT TIME ZONE 'Asia/Dhaka';
  RETURN QUERY SELECT l.kind,sum(l.paisa)::bigint FROM public.cash_ledger l
    WHERE l.created_at>=v_start AND l.created_at<v_end GROUP BY l.kind
    UNION ALL SELECT 'paid',coalesce(sum(r.paisa),0)::bigint FROM public.cash_requests r
      WHERE r.status='paid' AND r.reviewed_at>=v_start AND r.reviewed_at<v_end;
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_cash_users(p_search text DEFAULT ''::text, p_group text DEFAULT ''::text, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, nickname text, role text, is_verified boolean, balance bigint, total_earned bigint, total_spent bigint, matching_count bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT u.id,u.nickname,u.role,u.is_verified,coalesce(w.balance_paisa,0),coalesce(t.earned,0),coalesce(t.spent,0),u.matching_count
  FROM public.admin_list_users(p_search,p_group,p_offset) u LEFT JOIN public.cash_wallets w ON w.user_id=u.id
  LEFT JOIN LATERAL (
    SELECT sum(l.paisa) FILTER(WHERE l.kind IN ('earning','bonus'))::bigint AS earned,
      -sum(l.paisa) FILTER(WHERE l.kind='charge')::bigint AS spent
    FROM public.cash_ledger l WHERE l.user_id=u.id
  ) t ON true;
$function$

CREATE OR REPLACE FUNCTION public.admin_credit_user(p_user_id uuid, p_coins integer, p_reason text, p_request_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  actor uuid := auth.uid();
  credit_reason text := btrim(p_reason);
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF p_request_id IS NULL OR p_coins IS NULL OR p_coins <= 0 OR credit_reason IS NULL
    OR length(credit_reason) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Invalid manual credit'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id AND role = 'a') THEN
    RAISE EXCEPTION 'Group A user required';
  END IF;

  INSERT INTO support_private.manual_credit_log (request_id,user_id,admin_id,coins,reason)
    VALUES (p_request_id,p_user_id,actor,p_coins,credit_reason) ON CONFLICT (request_id) DO NOTHING;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM support_private.manual_credit_log WHERE request_id=p_request_id
      AND user_id=p_user_id AND admin_id=actor AND coins=p_coins AND reason=credit_reason) THEN RETURN; END IF;
    RAISE EXCEPTION 'Manual credit reference already used';
  END IF;

  UPDATE public.wallets SET balance=balance+p_coins,updated_at=now() WHERE user_id=p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Wallet not found'; END IF;
  INSERT INTO public.transactions (user_id,amount,type,description)
    VALUES (p_user_id,p_coins,'bonus','অ্যাডমিন কয়েন যোগ: ' || credit_reason);
  PERFORM support_private.post(p_user_id,NULL,'payment',
    format('অ্যাডমিন আপনার ওয়ালেটে %s কয়েন যোগ করেছেন।',p_coins),'manual_credit:' || p_request_id::text);
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_earnings_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  from_date timestamptz := date_trunc('month',now() AT TIME ZONE 'Asia/Dhaka') AT TIME ZONE 'Asia/Dhaka';
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
  RETURN (
    SELECT jsonb_build_object('paid_calls',count(*) FILTER (WHERE total_coins>0),
      'collected',coalesce(sum(total_coins),0),'listener',coalesce(sum(listener_coins),0),
      'platform',coalesce(sum(total_coins-listener_coins),0))
    FROM public.calls WHERE ended_at>=from_date
  );
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_group_ledger(p_group text, p_from date, p_to date, p_page integer)
 RETURNS TABLE(id bigint, user_id uuid, kind text, paisa bigint, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or public.is_admin() is distinct from true then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if p_group is null or p_group not in ('a','b') or p_page is null or p_page < 0
     or ((p_from is null) <> (p_to is null)) or p_from > p_to then
    raise exception 'Invalid ledger filters' using errcode = '22023';
  end if;
  return query
    select l.id, l.user_id, l.kind, l.paisa, l.created_at
    from public.cash_ledger l join public.profiles p on p.id = l.user_id
    where p.role = p_group
      and (p_from is null or l.created_at >= (p_from::timestamp at time zone 'Asia/Dhaka'))
      and (p_to is null or l.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Dhaka'))
    order by l.id desc limit 26 offset (p_page::bigint * 25);
end;
$function$

CREATE OR REPLACE FUNCTION public.admin_group_message(p_group text, p_id uuid DEFAULT NULL::uuid, p_body text DEFAULT NULL::text, p_expected integer DEFAULT NULL::integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  body text := btrim(p_body);
  recipients uuid[];
  recipient uuid;
  prior support_private.group_messages%rowtype;
begin
  if actor is null or public.is_admin() is distinct from true then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if p_group is null or p_group not in ('a','b') then raise exception 'Invalid group' using errcode = '22023'; end if;
  if p_id is null then
    return (select count(*)::integer from public.profiles p where p.role = p_group and not support_private.is_blocked(p.id));
  end if;
  if body is null or char_length(body) not between 1 and 1000 or p_expected is null or p_expected < 1 then
    raise exception 'Invalid message' using errcode = '22023';
  end if;
  insert into support_private.group_messages(id, actor_id, audience, body_hash)
    values (p_id, actor, p_group, md5(body)) on conflict (id) do nothing;
  if not found then
    select * into strict prior from support_private.group_messages where id = p_id;
    if prior.actor_id <> actor or prior.audience <> p_group or prior.body_hash <> md5(body) then
      raise exception 'Request ID already used' using errcode = '22023';
    end if;
    return prior.recipient_count;
  end if;
  select array(select p.id from public.profiles p where p.role = p_group and not support_private.is_blocked(p.id) order by p.id) into recipients;
  if cardinality(recipients) <> p_expected then
    raise exception 'Recipient count changed' using errcode = 'P0001';
  end if;
  foreach recipient in array recipients loop
    perform support_private.post(recipient, actor, 'message', body, 'group-message:' || p_id::text || ':' || recipient::text);
  end loop;
  update support_private.group_messages set recipient_count = cardinality(recipients) where id = p_id;
  return cardinality(recipients);
end;
$function$

CREATE OR REPLACE FUNCTION public.admin_list_users(p_search text DEFAULT ''::text, p_group text DEFAULT ''::text, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, nickname text, role text, is_verified boolean, created_at timestamp with time zone, balance integer, total_earned integer, total_spent integer, matching_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  search_term text := lower(left(btrim(coalesce(p_search, '')), 100));
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
    SELECT p.id, p.nickname, p.role, p.is_verified, p.created_at,
           w.balance, w.total_earned, w.total_spent, count(*) OVER ()
    FROM public.profiles p
    LEFT JOIN public.wallets w ON w.user_id = p.id
    WHERE (coalesce(p_group, '') = '' OR p.role = p_group)
      AND (search_term = '' OR strpos(lower(p.nickname), search_term) > 0 OR strpos(p.id::text, search_term) > 0)
    ORDER BY p.created_at DESC, p.id DESC
    LIMIT 25 OFFSET greatest(coalesce(p_offset, 0), 0);
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_payout_queue(p_status text DEFAULT 'pending'::text, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, user_id uuid, nickname text, coins integer, method text, account_number text, status text, due_date date, reserved boolean, mature boolean, reference text, matching_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
  RETURN QUERY
    SELECT q.id,q.user_id,p.nickname,q.coins,q.method,q.account_number,q.status,
      days.due_date,q.reserved_transaction_id IS NOT NULL,
      days.due_date <= (now() AT TIME ZONE 'Asia/Dhaka')::date,review.reference,count(*) OVER ()
    FROM public.payout_requests q JOIN public.profiles p ON p.id=q.user_id
    LEFT JOIN support_private.payout_review_log review ON review.payout_id=q.id
    CROSS JOIN LATERAL (SELECT support_private.next_payout_day((q.created_at AT TIME ZONE 'Asia/Dhaka')::date) AS due_date) days
    WHERE q.status=p_status ORDER BY days.due_date,q.created_at,q.id
    LIMIT 25 OFFSET greatest(coalesce(p_offset,0),0);
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_review_cash(p_id uuid, p_action text, p_method text DEFAULT NULL::text, p_ref text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r public.cash_requests%ROWTYPE;
  reference text:=upper(btrim(p_ref));
  method_name text;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
  SELECT * INTO STRICT r FROM public.cash_requests WHERE id=p_id FOR UPDATE;
  IF r.status <> 'pending' THEN RETURN; END IF;
  IF p_action='rejected' THEN
    UPDATE public.cash_requests SET status='rejected',reviewed_by=auth.uid(),reviewed_at=now() WHERE id=p_id;
    IF r.kind='withdrawal' THEN PERFORM support_private.cash_post(r.user_id,'refund',r.paisa,r.id,'বাতিল উত্তোলনের টাকা ফেরত'); END IF;
  ELSE
    method_name:=CASE WHEN r.kind='deposit' THEN p_method ELSE r.method END;
    IF method_name IS NULL OR method_name NOT IN ('bkash','nagad','rocket') OR
       reference IS NULL OR reference !~ '^[A-Z0-9]{4,40}$' THEN RAISE EXCEPTION 'Invalid payment reference'; END IF;
    IF r.kind='deposit' AND p_action='approved' THEN
      UPDATE public.cash_requests SET status=p_action,ref=reference,method=method_name,reviewed_by=auth.uid(),reviewed_at=now() WHERE id=p_id;
      PERFORM support_private.cash_post(r.user_id,'deposit',r.paisa,r.id,'যাচাইকৃত টাকা জমা');
    ELSIF r.kind='withdrawal' AND p_action='paid' AND r.due_on <= (now() AT TIME ZONE 'Asia/Dhaka')::date THEN
      UPDATE public.cash_requests SET status=p_action,ref=reference,reviewed_by=auth.uid(),reviewed_at=now() WHERE id=p_id;
    ELSE RAISE EXCEPTION 'Invalid status or payment not due';
    END IF;
  END IF;
  PERFORM support_private.post(r.user_id,NULL,CASE WHEN r.kind='deposit' THEN 'payment' ELSE 'withdrawal' END,
    CASE p_action WHEN 'approved' THEN 'ওয়ালেটে টাকা যোগ হয়েছে।' WHEN 'paid' THEN 'উত্তোলনের টাকা পাঠানো হয়েছে।'
      ELSE 'টাকার রিকোয়েস্ট বাতিল হয়েছে।' END,'cash_review:'||p_id::text);
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_review_payout(p_id uuid, p_status text, p_reference text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  request public.payout_requests%ROWTYPE;
  payment_reference text := upper(btrim(p_reference));
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('paid','rejected') THEN RAISE EXCEPTION 'Invalid status'; END IF;
  SELECT * INTO STRICT request FROM public.payout_requests WHERE id=p_id FOR UPDATE;
  IF request.status <> 'pending' THEN RAISE EXCEPTION 'Request already processed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.transactions WHERE id=request.reserved_transaction_id AND user_id=request.user_id AND type='payout' AND amount=-request.coins) THEN
    RAISE EXCEPTION 'Unreconciled wallet reservation';
  END IF;

  IF p_status='paid' THEN
    IF support_private.next_payout_day((request.created_at AT TIME ZONE 'Asia/Dhaka')::date) > (now() AT TIME ZONE 'Asia/Dhaka')::date THEN
      RAISE EXCEPTION 'Payout is not due';
    END IF;
    IF payment_reference IS NULL OR payment_reference !~ '^[A-Z0-9]{4,40}$' THEN RAISE EXCEPTION 'Valid payment reference required'; END IF;
  ELSE
    payment_reference := NULL;
    UPDATE public.wallets SET balance=balance+request.coins,updated_at=now() WHERE user_id=request.user_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Wallet not found'; END IF;
    INSERT INTO public.transactions(user_id,amount,type,description)
      VALUES(request.user_id,request.coins,'refund','উত্তোলন বাতিল: ' || p_id::text);
  END IF;

  INSERT INTO support_private.payout_review_log(payout_id,actor_id,status,method,reference)
    VALUES (request.id,auth.uid(),p_status,request.method,payment_reference);
  UPDATE public.payout_requests SET status=p_status WHERE id=p_id;
  PERFORM support_private.post(request.user_id,NULL,'withdrawal',
    CASE WHEN p_status='paid' THEN 'উত্তোলনের টাকা পরিশোধ করা হয়েছে।'
         ELSE 'উত্তোলন বাতিল হয়েছে। কয়েন ওয়ালেটে ফেরত গেছে।' END,
    'payout_review:' || p_id::text);
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_set_account_closed(p_user uuid, p_closed boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE old_ban timestamptz; closure_until timestamptz;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF p_closed IS NULL THEN RAISE EXCEPTION 'Account status required'; END IF;
  PERFORM 1 FROM public.profiles WHERE id = p_user AND role IN ('a', 'b') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account not found'; END IF;
  IF p_closed THEN
    SELECT banned_until INTO STRICT old_ban FROM auth.users WHERE id = p_user FOR UPDATE;
    closure_until := GREATEST(now() + interval '100 years', old_ban);
    INSERT INTO support_private.closed_accounts(user_id, previous_ban, closure_ban)
      VALUES (p_user, old_ban, closure_until) ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN RETURN; END IF;
    UPDATE auth.users SET banned_until = closure_until WHERE id = p_user;
    DELETE FROM auth.sessions WHERE user_id = p_user;
    UPDATE public.presence SET is_online = false WHERE user_id = p_user;
  ELSE
    DELETE FROM support_private.closed_accounts WHERE user_id = p_user
      RETURNING previous_ban, closure_ban INTO old_ban, closure_until;
    IF NOT FOUND THEN RETURN; END IF;
    UPDATE auth.users SET banned_until = old_ban WHERE id = p_user AND banned_until = closure_until;
  END IF;
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_set_account_suspended(p_user uuid, p_suspended boolean, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  existing support_private.closed_accounts%rowtype;
  reason_text text := nullif(btrim(p_reason), '');
begin
  if public.is_admin() is distinct from true then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if p_suspended is null or (p_suspended and reason_text is null) or char_length(reason_text) > 500 then
    raise exception 'Invalid suspension request' using errcode = '22023';
  end if;
  perform 1 from public.profiles where id = p_user and role in ('a', 'b') for update;
  if not found then raise exception 'Account not found'; end if;
  select * into existing from support_private.closed_accounts where user_id = p_user;
  if found then
    if not existing.temporary then raise exception 'Account already closed'; end if;
    if p_suspended then return; end if;
  elsif not p_suspended then
    return;
  end if;
  perform public.admin_set_account_closed(p_user, p_suspended);
  if p_suspended then
    update support_private.closed_accounts set temporary = true where user_id = p_user;
  end if;
  insert into support_private.account_suspension_events(user_id, actor_id, suspended, reason)
    values (p_user, auth.uid(), p_suspended, reason_text);
end;
$function$

CREATE OR REPLACE FUNCTION public.admin_set_cash_rate(p_media text, p_paisa integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE old_rate public.cash_rates%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501'; END IF;
  SELECT * INTO STRICT old_rate FROM public.cash_rates WHERE media=p_media FOR UPDATE;
  IF p_paisa IS NULL OR p_paisa<old_rate.listener_paisa OR p_paisa>100000000 THEN
    RAISE EXCEPTION 'Rate must cover listener payment';
  END IF;
  IF old_rate.customer_paisa=p_paisa THEN RETURN; END IF;
  UPDATE public.cash_rates SET customer_paisa=p_paisa WHERE media=p_media;
  INSERT INTO support_private.cash_rate_history(media,old_paisa,new_paisa,actor) VALUES(p_media,old_rate.customer_paisa,p_paisa,auth.uid());
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_set_listener_rate(p_media text, p_paisa integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  current_rate public.cash_rates%rowtype;
begin
  if auth.uid() is null or public.is_admin() is distinct from true then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  select * into strict current_rate from public.cash_rates where media = p_media for update;
  if p_paisa is null or p_paisa <= 0 or p_paisa > current_rate.customer_paisa then
    raise exception 'Listener rate must be positive and cannot exceed customer rate' using errcode = '22023';
  end if;
  if p_paisa = current_rate.listener_paisa then return; end if;
  update public.cash_rates set listener_paisa = p_paisa where media = p_media;
end;
$function$

CREATE OR REPLACE FUNCTION public.admin_set_user_blocked(p_user_id uuid, p_blocked boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF p_blocked IS NULL THEN RAISE EXCEPTION 'Block status required'; END IF;
  INSERT INTO public.support_threads (user_id, nickname)
    SELECT id, nickname FROM public.profiles WHERE id = p_user_id AND role IN ('a','b')
    ON CONFLICT (user_id) DO NOTHING;
  UPDATE public.support_threads SET blocked = p_blocked
    WHERE user_id = p_user_id AND blocked IS DISTINCT FROM p_blocked;
  IF FOUND THEN
    IF p_blocked THEN
      UPDATE public.presence SET is_online = false WHERE user_id = p_user_id AND is_online;
    END IF;
    INSERT INTO support_private.account_action_log (user_id, actor_id, blocked)
      VALUES (p_user_id, auth.uid(), p_blocked);
  ELSIF NOT EXISTS (SELECT 1 FROM public.support_threads WHERE user_id = p_user_id) THEN
    RAISE EXCEPTION 'User not found';
  END IF;
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_set_user_verified(p_user_id uuid, p_verified boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  previous boolean;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF p_verified IS NULL THEN RAISE EXCEPTION 'Verification status is required'; END IF;
  SELECT p.is_verified INTO STRICT previous FROM public.profiles p
    WHERE p.id = p_user_id AND p.role IN ('a', 'b') FOR UPDATE;
  IF previous = p_verified THEN RETURN; END IF;
  UPDATE public.profiles SET is_verified = p_verified WHERE id = p_user_id;
  INSERT INTO public.admin_verification_log(actor_id, user_id, was_verified, is_verified)
    VALUES (auth.uid(), p_user_id, previous, p_verified);
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_user_activity(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'transactions', coalesce((
      SELECT jsonb_agg(to_jsonb(tx) ORDER BY tx.created_at DESC, tx.id DESC) FROM (
        SELECT t.id, t.type, t.amount, t.created_at
        FROM public.transactions t WHERE t.user_id = p_user_id
        ORDER BY t.created_at DESC, t.id DESC LIMIT 10
      ) tx
    ), '[]'::jsonb),
    'calls', coalesce((
      SELECT jsonb_agg(to_jsonb(c) ORDER BY c.started_at DESC, c.id DESC) FROM (
        SELECT s.id, s.started_at, s.ended_at, s.duration_minutes, s.caller_id = p_user_id AS outgoing
        FROM public.calls s WHERE s.caller_id = p_user_id OR s.listener_id = p_user_id
        ORDER BY s.started_at DESC, s.id DESC LIMIT 10
      ) c
    ), '[]'::jsonb)
  );
END;
$function$

CREATE OR REPLACE FUNCTION public.admin_user_profile(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if public.is_admin() is distinct from true then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'id', p.id, 'nickname', p.nickname, 'role', p.role, 'is_verified', p.is_verified,
      'avatar_url', p.avatar_url, 'language', p.language, 'registered_at', u.created_at,
      'phone', coalesce(nullif(p.phone, ''), nullif(u.phone, '')),
      'email', u.email,
      'balance', coalesce(w.balance_paisa, 0), 'total_earned', coalesce(t.earned, 0),
      'total_spent', coalesce(t.spent, 0),
      'status', case when c.temporary then 'suspended' when c.user_id is not null then 'closed'
        when u.banned_until > now() then 'restricted' else 'active' end,
      'suspension', (select jsonb_build_object('suspended', e.suspended, 'reason', e.reason,
        'at', e.created_at, 'actor_id', e.actor_id)
        from support_private.account_suspension_events e
        where e.user_id = p.id order by e.id desc limit 1))
    from public.profiles p
    join auth.users u on u.id = p.id
    left join public.cash_wallets w on w.user_id = p.id
    left join support_private.closed_accounts c on c.user_id = p.id
    left join lateral (
      select sum(l.paisa) filter (where l.kind in ('earning', 'bonus')) as earned,
             -sum(l.paisa) filter (where l.kind = 'charge') as spent
      from public.cash_ledger l where l.user_id = p.id
    ) t on true
    where p.id = p_user
  );
end;
$function$

CREATE OR REPLACE FUNCTION public.approve_topup(p_request_id uuid, p_method text, p_transaction_id text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  request public.topup_requests%ROWTYPE;
  payment_reference text := upper(btrim(p_transaction_id));
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  IF p_method IS NULL OR p_method NOT IN ('bkash', 'nagad', 'rocket')
      OR payment_reference IS NULL OR payment_reference !~ '^[A-Z0-9]{4,40}$' THEN
    RAISE EXCEPTION 'Valid payment reference required';
  END IF;

  SELECT * INTO STRICT request FROM public.topup_requests
    WHERE id = p_request_id FOR UPDATE;
  IF request.status <> 'pending' THEN
    RAISE EXCEPTION 'Request already processed';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('topup:' || p_method || ':' || payment_reference, 0)
  );
  IF EXISTS (
    SELECT 1 FROM public.topup_requests
      WHERE status = 'approved' AND method = p_method
        AND upper(btrim(transaction_id)) = payment_reference
  ) THEN
    RAISE EXCEPTION 'Payment reference already used';
  END IF;

  UPDATE public.wallets SET balance = balance + request.coins, updated_at = now()
    WHERE user_id = request.user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Wallet not found';
  END IF;

  INSERT INTO public.transactions (user_id, amount, type, description)
    VALUES (request.user_id, request.coins, 'purchase',
      'কয়েন ক্রয়: ' || request.amount_bdt || ' টাকা (' || p_method || ')');

  UPDATE public.topup_requests
    SET status = 'approved', method = p_method, transaction_id = payment_reference
    WHERE id = request.id;
END;
$function$

CREATE OR REPLACE FUNCTION public.call_agora_context(p_call uuid)
 RETURNS TABLE(app_id text, encrypted_certificate text, participant integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE dispatch public.cash_dispatches%ROWTYPE; actor uuid := auth.uid();
BEGIN
  SELECT * INTO dispatch FROM public.cash_dispatches WHERE call_id = p_call AND state = 'connected' FOR UPDATE;
  IF NOT FOUND OR actor IS NULL OR (actor <> dispatch.caller_id AND actor IS DISTINCT FROM dispatch.listener_id)
    OR support_private.is_blocked(actor) THEN
    RAISE EXCEPTION 'Call access required' USING ERRCODE = '42501';
  END IF;
  INSERT INTO support_private.call_media_provider(call_id, agora_config_id)
    VALUES (p_call, (SELECT id FROM support_private.agora_configs ORDER BY id DESC LIMIT 1))
    ON CONFLICT (call_id) DO NOTHING;
  RETURN QUERY SELECT c.app_id, c.encrypted_certificate, CASE WHEN actor = dispatch.caller_id THEN 1 ELSE 2 END
    FROM support_private.call_media_provider p
    LEFT JOIN support_private.agora_configs c ON c.id = p.agora_config_id WHERE p.call_id = p_call;
END;
$function$

CREATE OR REPLACE FUNCTION public.cancel_call_request(p_request_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  update call_requests set status = 'cancelled'
   where id = p_request_id and caller_id = auth.uid() and status = 'pending';
  if not found then raise exception 'Pending request not found'; end if;
end;
$function$

CREATE OR REPLACE FUNCTION public.cash_answer_call(p_dispatch uuid, p_accept boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=auth.uid(); d public.cash_dispatches%ROWTYPE; accepted_call uuid;
BEGIN
  IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=actor AND role='b') THEN
    RAISE EXCEPTION 'Listener access required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO d FROM public.cash_dispatches WHERE id=p_dispatch FOR UPDATE;
  IF NOT FOUND OR d.state<>'ringing' OR d.expires_at<=clock_timestamp() THEN RETURN NULL; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.cash_offers WHERE dispatch_id=d.id AND listener_id=actor AND state='ringing') THEN RETURN NULL; END IF;
  IF p_accept IS DISTINCT FROM true THEN
    UPDATE public.cash_offers SET state='closed' WHERE dispatch_id=d.id AND listener_id=actor;
    IF NOT EXISTS(SELECT 1 FROM public.cash_offers WHERE dispatch_id=d.id AND state='ringing') THEN
      PERFORM support_private.cash_close(d.id,clock_timestamp());
    END IF;
    RETURN NULL;
  END IF;
  IF support_private.is_blocked(actor) OR support_private.is_blocked(d.caller_id) THEN RETURN NULL; END IF;
  UPDATE public.presence SET is_busy=true WHERE user_id=actor AND is_online AND NOT is_busy AND (CASE d.media WHEN 'audio' THEN accepts_audio WHEN 'video' THEN accepts_video ELSE false END) AND NOT EXISTS (SELECT 1 FROM support_private.call_answer_reservations r WHERE r.listener_id=actor AND r.hold_until>clock_timestamp() AND r.dispatch_id<>d.id) AND support_private.presence_reachable(actor,last_seen);
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO public.calls(caller_id,listener_id) VALUES (d.caller_id,actor) RETURNING id INTO accepted_call;
  UPDATE public.cash_dispatches SET state='connected',listener_id=actor,call_id=accepted_call,accepted_at=clock_timestamp() WHERE id=d.id;
  UPDATE public.cash_offers SET state='closed' WHERE dispatch_id=d.id AND state='ringing';
  RETURN accepted_call;
END;
$function$

CREATE OR REPLACE FUNCTION public.cash_confirm_call(p_call uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE d public.cash_dispatches%ROWTYPE; actor uuid:=auth.uid(); started timestamptz; free_left int; balance bigint;
BEGIN
  SELECT * INTO d FROM public.cash_dispatches WHERE call_id=p_call FOR UPDATE;
  IF NOT FOUND OR actor IS NULL OR actor NOT IN (d.caller_id,d.listener_id) THEN RAISE EXCEPTION 'Call access required' USING ERRCODE='42501'; END IF;
  IF d.state='closed' THEN RETURN d.closed_at; END IF;
  IF support_private.is_blocked(d.caller_id) OR support_private.is_blocked(d.listener_id) OR
    least(coalesce(d.stop_at,d.accepted_at+interval '45 seconds'),
      coalesce(CASE WHEN d.media_at IS NOT NULL THEN least(d.caller_seen_at,d.listener_seen_at)+interval '15 seconds' END,'infinity'))<=clock_timestamp() THEN
    PERFORM support_private.cash_close(d.id,least(clock_timestamp(),
      least(d.caller_seen_at,d.listener_seen_at)+interval '3 seconds'));
    RETURN clock_timestamp();
  END IF;
  UPDATE public.cash_dispatches SET caller_ready=caller_ready OR actor=caller_id,
    listener_ready=listener_ready OR actor=listener_id,
    caller_seen_at=CASE WHEN actor=caller_id THEN clock_timestamp() ELSE caller_seen_at END,
    listener_seen_at=CASE WHEN actor=listener_id THEN clock_timestamp() ELSE listener_seen_at END
    WHERE id=d.id RETURNING * INTO d;
  IF d.media_at IS NOT NULL THEN RETURN d.stop_at; END IF;
  IF NOT (d.caller_ready AND d.listener_ready) THEN RETURN NULL; END IF;
  started:=clock_timestamp();
  INSERT INTO public.daily_free_usage(user_id,usage_date,used_seconds)
    VALUES(d.caller_id,(started AT TIME ZONE 'Asia/Dhaka')::date,0) ON CONFLICT DO NOTHING;
  SELECT greatest(0,60-used_seconds) INTO STRICT free_left FROM public.daily_free_usage
    WHERE user_id=d.caller_id AND usage_date=(started AT TIME ZONE 'Asia/Dhaka')::date FOR UPDATE;
  SELECT balance_paisa INTO balance FROM public.cash_wallets WHERE user_id=d.caller_id;
  UPDATE public.cash_dispatches SET media_at=started,free_seconds=free_left,
    stop_at=started+make_interval(secs=>free_left+(coalesce(balance,0)/d.customer_paisa)::double precision*60)
  WHERE id=d.id RETURNING stop_at INTO d.stop_at;
  RETURN d.stop_at;
END;
$function$

CREATE OR REPLACE FUNCTION public.cash_confirm_call_answer(p_dispatch uuid, p_token uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (select 1 from public.cash_offers where dispatch_id = p_dispatch and listener_id = auth.uid()) then return null; end if;
  perform 1 from public.cash_dispatches where id = p_dispatch for update;
  if not exists (select 1 from support_private.call_answer_reservations
    where dispatch_id = p_dispatch and listener_id = auth.uid() and token = p_token and hold_until > clock_timestamp())
  then return null; end if;
  return public.cash_answer_call(p_dispatch, true);
end;
$function$

CREATE OR REPLACE FUNCTION public.cash_end_call(p_id uuid, p_connected boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE d public.cash_dispatches%ROWTYPE; actor uuid:=auth.uid();
BEGIN
  SELECT * INTO d FROM public.cash_dispatches WHERE
    CASE WHEN p_connected THEN call_id=p_id ELSE id=p_id END FOR UPDATE;
  IF NOT FOUND OR actor IS NULL OR NOT (actor=d.caller_id OR coalesce(actor=d.listener_id,false)) THEN
    RAISE EXCEPTION 'Call access required' USING ERRCODE='42501';
  END IF;
  PERFORM support_private.cash_close(d.id, CASE
    WHEN d.media_at IS NOT NULL AND least(d.caller_seen_at,d.listener_seen_at)<clock_timestamp()-interval '15 seconds'
    THEN least(d.caller_seen_at,d.listener_seen_at)+interval '3 seconds'
    ELSE clock_timestamp() END);
END;
$function$

CREATE OR REPLACE FUNCTION public.cash_incoming()
 RETURNS SETOF cash_offers
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=auth.uid();
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=actor AND role='b') THEN RETURN; END IF;
  PERFORM support_private.cash_reap(actor);
  RETURN QUERY SELECT o.* FROM public.cash_offers o JOIN public.presence s ON s.user_id=o.listener_id
    WHERE o.listener_id=actor AND o.state='ringing' AND s.is_online AND NOT s.is_busy
    AND (CASE o.media WHEN 'audio' THEN s.accepts_audio WHEN 'video' THEN s.accepts_video ELSE false END)
    AND expires_at>clock_timestamp() ORDER BY expires_at,dispatch_id LIMIT 1;
END;
$function$

CREATE OR REPLACE FUNCTION public.cash_request(p_id uuid, p_kind text, p_paisa bigint, p_method text DEFAULT NULL::text, p_account text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  actor uuid:=auth.uid();
  member_role text;
  created uuid;
  account_number text:=btrim(p_account);
BEGIN
  SELECT role INTO member_role FROM public.profiles WHERE id=actor;
  IF member_role IS NULL OR support_private.is_blocked(actor) OR
     NOT coalesce((p_kind='deposit' AND member_role='a') OR (p_kind='withdrawal' AND member_role='b'),false) THEN
    RAISE EXCEPTION 'Cash request not available' USING ERRCODE='42501';
  END IF;
  IF p_id IS NULL OR p_paisa IS NULL OR p_paisa NOT BETWEEN 1 AND 100000000 THEN
    RAISE EXCEPTION 'Invalid cash amount';
  END IF;
  IF p_kind='withdrawal' AND (p_paisa<10000 OR p_method IS NULL OR
      p_method NOT IN ('bkash','nagad','rocket') OR account_number IS NULL OR account_number !~ '^[0-9]{6,20}$') THEN
    RAISE EXCEPTION 'Invalid withdrawal details';
  END IF;
  INSERT INTO public.cash_requests(id,user_id,kind,paisa,method,account,due_on)
    VALUES(p_id,actor,p_kind,p_paisa,
      CASE WHEN p_kind='withdrawal' THEN p_method END,
      CASE WHEN p_kind='withdrawal' THEN account_number END,
      CASE WHEN p_kind='withdrawal' THEN support_private.next_payout_day((now() AT TIME ZONE 'Asia/Dhaka')::date) END)
    ON CONFLICT(id) DO NOTHING RETURNING id INTO created;
  IF NOT FOUND THEN
    IF EXISTS(SELECT 1 FROM public.cash_requests r WHERE r.id=p_id AND r.user_id=actor
      AND r.kind=p_kind AND r.paisa=p_paisa AND (p_kind='deposit' OR (r.method=p_method AND r.account=account_number))) THEN RETURN p_id; END IF;
    RAISE EXCEPTION 'Request reference already used';
  END IF;
  IF p_kind='withdrawal' THEN
    PERFORM support_private.cash_post(actor,'withdrawal',-p_paisa,p_id,'উত্তোলনের জন্য সংরক্ষিত');
  END IF;
  PERFORM support_private.post(actor,NULL,CASE WHEN p_kind='deposit' THEN 'payment' ELSE 'withdrawal' END,
    format('টাকার রিকোয়েস্ট: ৳%s',round(p_paisa::numeric/100,2)),'cash_request:'||p_id::text);
  RETURN created;
END;
$function$

CREATE OR REPLACE FUNCTION public.cash_reserve_call_answer(p_dispatch uuid, p_token uuid, p_release boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  d public.cash_dispatches%rowtype;
begin
  if actor is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if not exists (select 1 from public.cash_offers where dispatch_id = p_dispatch and listener_id = actor) then return 'unavailable'; end if;
  select * into d from public.cash_dispatches where id = p_dispatch for update;
  if p_release then
    delete from support_private.call_answer_reservations where dispatch_id = p_dispatch and listener_id = actor and token = p_token;
    return 'released';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 2));
  if EXISTS (SELECT 1 FROM support_private.call_answer_reservations r WHERE r.listener_id=actor AND r.hold_until>clock_timestamp() AND r.dispatch_id<>p_dispatch) then return 'held'; end if;
  if d.listener_id is distinct from actor and d.state = 'connected' then return 'taken'; end if;
  if d.state is distinct from 'ringing' or d.expires_at <= clock_timestamp()
    or support_private.is_blocked(actor) or support_private.is_blocked(d.caller_id)
    or not exists (select 1 from public.cash_offers where dispatch_id = p_dispatch and listener_id = actor and state = 'ringing')
    or not exists (select 1 from public.presence where user_id = actor and is_online and not is_busy and (CASE d.media WHEN 'audio' THEN accepts_audio WHEN 'video' THEN accepts_video ELSE false END) and support_private.presence_reachable(actor,last_seen))
  then return 'unavailable'; end if;

  insert into support_private.call_answer_reservations as r (dispatch_id,listener_id,token,hold_until)
    values (d.id, actor, p_token, least(d.expires_at, clock_timestamp() + interval '12 seconds'))
    on conflict (dispatch_id) do update set listener_id = excluded.listener_id, token = excluded.token, hold_until = excluded.hold_until
    where r.hold_until <= clock_timestamp();
  if found then return 'reserved'; end if;
  return 'held';
end;
$function$

CREATE OR REPLACE FUNCTION public.cash_start_call(p_media text, p_expected_paisa integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  actor uuid:=auth.uid();
  d public.cash_dispatches%ROWTYPE;
  rate public.cash_rates%ROWTYPE;
  free_left int;
  balance bigint;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=actor AND role='a') OR support_private.is_blocked(actor) THEN
    RAISE EXCEPTION 'Caller access required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO STRICT rate FROM public.cash_rates WHERE media=p_media;
  IF p_expected_paisa IS DISTINCT FROM rate.customer_paisa THEN RAISE EXCEPTION 'Call rate changed'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text,1));
  PERFORM support_private.cash_reap(actor);
  SELECT * INTO d FROM public.cash_dispatches WHERE caller_id=actor AND state IN ('ringing','connected') FOR UPDATE;
  IF FOUND THEN
    IF (d.state='ringing' AND d.expires_at<=clock_timestamp()) OR (d.state='connected' AND
      coalesce(d.stop_at,d.accepted_at+interval '45 seconds')<=clock_timestamp()) THEN
      PERFORM support_private.cash_close(d.id,clock_timestamp());
    ELSE RAISE EXCEPTION 'A call is already active'; END IF;
  END IF;
  SELECT greatest(0,60-used_seconds) INTO free_left FROM public.daily_free_usage
    WHERE user_id=actor AND usage_date=(now() AT TIME ZONE 'Asia/Dhaka')::date;
  SELECT balance_paisa INTO balance FROM public.cash_wallets WHERE user_id=actor;
  IF coalesce(free_left,60)=0 AND coalesce(balance,0)<rate.customer_paisa THEN RAISE EXCEPTION 'Insufficient cash balance'; END IF;
  INSERT INTO public.cash_dispatches(caller_id,media,customer_paisa,listener_paisa)
    VALUES(actor,p_media,rate.customer_paisa,rate.listener_paisa) RETURNING * INTO d;
  INSERT INTO public.cash_offers(dispatch_id,listener_id,caller_id,media,expires_at)
    SELECT d.id,p.id,actor,p_media,d.expires_at FROM public.presence presence
      JOIN public.profiles p ON p.id=presence.user_id
    WHERE p.role='b' AND presence.is_online AND NOT presence.is_busy
      AND (CASE p_media WHEN 'audio' THEN presence.accepts_audio WHEN 'video' THEN presence.accepts_video ELSE false END) AND NOT EXISTS (SELECT 1 FROM support_private.call_answer_reservations r WHERE r.listener_id=p.id AND r.hold_until>clock_timestamp())
      AND support_private.presence_reachable(presence.user_id,presence.last_seen) AND NOT support_private.is_blocked(p.id);
  IF NOT FOUND THEN RAISE EXCEPTION 'No listener available'; END IF;
  RETURN d.id;
END;
$function$

CREATE OR REPLACE FUNCTION public.confirm_call_media(p_call_id uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  actor uuid := auth.uid();
  session_call public.calls%ROWTYPE;
  meter support_private.call_meter%ROWTYPE;
  start_time timestamptz;
  free_seconds integer;
  available_coins integer;
BEGIN
  SELECT * INTO session_call FROM public.calls WHERE id=p_call_id FOR UPDATE;
  IF NOT FOUND OR actor IS NULL OR actor NOT IN (session_call.caller_id,session_call.listener_id) THEN
    RAISE EXCEPTION 'Call not found' USING ERRCODE='42501';
  END IF;
  IF session_call.ended_at IS NOT NULL THEN RETURN session_call.ended_at; END IF;
  IF support_private.is_blocked(session_call.caller_id) OR support_private.is_blocked(session_call.listener_id) THEN
    RETURN clock_timestamp();
  END IF;
  INSERT INTO support_private.call_meter(call_id,caller_connected,listener_connected)
    VALUES (p_call_id,actor=session_call.caller_id,actor=session_call.listener_id)
  ON CONFLICT (call_id) DO UPDATE SET
    caller_connected=support_private.call_meter.caller_connected OR excluded.caller_connected,
    listener_connected=support_private.call_meter.listener_connected OR excluded.listener_connected
  RETURNING * INTO meter;
  IF meter.stop_at IS NOT NULL THEN RETURN meter.stop_at; END IF;
  IF NOT (meter.caller_connected AND meter.listener_connected) THEN RETURN NULL; END IF;

  start_time := clock_timestamp();
  SELECT greatest(0,60-used_seconds) INTO free_seconds FROM public.daily_free_usage
    WHERE user_id=session_call.caller_id AND usage_date=(start_time AT TIME ZONE 'Asia/Dhaka')::date;
  SELECT balance INTO available_coins FROM public.wallets WHERE user_id=session_call.caller_id;
  UPDATE support_private.call_meter
    SET media_started_at=start_time, stop_at=start_time + make_interval(secs => coalesce(free_seconds,60)::double precision + (coalesce(available_coins,0)/10)::double precision*60)
    WHERE call_id=p_call_id RETURNING stop_at INTO meter.stop_at;
  RETURN meter.stop_at;
END;
$function$

CREATE OR REPLACE FUNCTION public.consume_daily_free_seconds(p_seconds integer)
 RETURNS TABLE(consumed_seconds integer, remaining_seconds integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                    DECLARE
                      v_user UUID;
                        v_role TEXT;
                          v_date DATE;
                            v_used INTEGER;
                              v_consume INTEGER;
                              BEGIN
                                v_user := auth.uid();

                                  IF v_user IS NULL OR p_seconds IS NULL OR p_seconds <= 0 THEN
                                      RAISE EXCEPTION 'Invalid request';
                                        END IF;

                                          SELECT role INTO v_role
                                            FROM public.profiles
                                              WHERE id = v_user;

                                                IF v_role IS DISTINCT FROM 'a' THEN
                                                    RAISE EXCEPTION 'Only Group A allowed';
                                                      END IF;

                                                        v_date := (NOW() AT TIME ZONE 'Asia/Dhaka')::DATE;

                                                          INSERT INTO public.daily_free_usage (user_id, usage_date)
                                                            VALUES (v_user, v_date)
                                                              ON CONFLICT (user_id, usage_date) DO NOTHING;

                                                                SELECT used_seconds INTO v_used
                                                                  FROM public.daily_free_usage
                                                                    WHERE user_id = v_user
                                                                        AND usage_date = v_date
                                                                          FOR UPDATE;

                                                                            v_consume := LEAST(p_seconds, 60 - v_used);

                                                                              UPDATE public.daily_free_usage
                                                                                SET used_seconds = used_seconds + v_consume,
                                                                                      updated_at = NOW()
                                                                                        WHERE user_id = v_user
                                                                                            AND usage_date = v_date;

                                                                                              RETURN QUERY
                                                                                                SELECT v_consume, 60 - v_used - v_consume;
                                                                                                END;
                                                                                                $function$

CREATE OR REPLACE FUNCTION public.finish_call(p_call_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  actor uuid := auth.uid();
  session_call public.calls%ROWTYPE;
  meter support_private.call_meter%ROWTYPE;
  end_time timestamptz := clock_timestamp();
  usage_day date;
  elapsed integer := 0;
  free_left integer;
  caller_balance integer;
  charged integer := 0;
  earned integer := 0;
BEGIN
  SELECT * INTO session_call FROM public.calls WHERE id=p_call_id FOR UPDATE;
  IF NOT FOUND OR actor IS NULL OR actor NOT IN (session_call.caller_id,session_call.listener_id) THEN
    RAISE EXCEPTION 'Call not found' USING ERRCODE='42501';
  END IF;
  IF session_call.ended_at IS NOT NULL THEN RETURN; END IF;
  SELECT * INTO meter FROM support_private.call_meter WHERE call_id=p_call_id;

  IF meter.media_started_at IS NOT NULL THEN
    elapsed := greatest(0,ceil(extract(epoch FROM (least(end_time,meter.stop_at)-meter.media_started_at)))::integer);
    usage_day := (meter.media_started_at AT TIME ZONE 'Asia/Dhaka')::date;
    INSERT INTO public.daily_free_usage(user_id,usage_date,used_seconds)
      VALUES(session_call.caller_id,usage_day,0) ON CONFLICT DO NOTHING;
    SELECT greatest(0,60-used_seconds) INTO STRICT free_left FROM public.daily_free_usage
      WHERE user_id=session_call.caller_id AND usage_date=usage_day FOR UPDATE;
    UPDATE public.daily_free_usage SET used_seconds=used_seconds+least(elapsed,free_left), updated_at=end_time
      WHERE user_id=session_call.caller_id AND usage_date=usage_day;
    PERFORM 1 FROM public.wallets WHERE user_id IN (session_call.caller_id,session_call.listener_id)
      ORDER BY user_id FOR UPDATE;
    SELECT balance INTO caller_balance FROM public.wallets WHERE user_id=session_call.caller_id;
    IF caller_balance IS NOT NULL AND EXISTS(SELECT 1 FROM public.wallets WHERE user_id=session_call.listener_id) THEN
      charged := 10*least((greatest(elapsed-free_left,0)+59)/60,caller_balance/10);
      earned := charged/2;
    END IF;
    IF charged>0 THEN
      UPDATE public.wallets SET balance=balance-charged,total_spent=total_spent+charged,updated_at=end_time WHERE user_id=session_call.caller_id;
      UPDATE public.wallets SET balance=balance+earned,total_earned=total_earned+earned,updated_at=end_time WHERE user_id=session_call.listener_id;
      INSERT INTO public.transactions(user_id,amount,type,description) VALUES
        (session_call.caller_id,-charged,'spend','কল চার্জ: ' || p_call_id::text),
        (session_call.listener_id,earned,'earning','কল আয়: ' || p_call_id::text);
    END IF;
  ELSE
    -- Existing clients and calls that never confirmed media do not incur charges.
    elapsed := greatest(0,ceil(extract(epoch FROM (end_time-session_call.started_at)))::integer);
  END IF;

  UPDATE public.calls SET ended_at=end_time,duration_minutes=(elapsed+59)/60,total_coins=charged,listener_coins=earned WHERE id=p_call_id;
  UPDATE public.presence SET is_busy=false WHERE user_id=session_call.listener_id;
  UPDATE public.call_requests SET status='cancelled' WHERE id=session_call.call_request_id AND status='pending';
END;
$function$

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  new_role text;
  BEGIN
    new_role := COALESCE(
        NULLIF(lower(trim(new.raw_user_meta_data->>'role')), ''),
            'a'
              );

                IF new_role NOT IN ('a', 'b') THEN
                    new_role := 'a';
                      END IF;

                        INSERT INTO public.profiles (id, nickname, phone, role)
                          VALUES (
                              new.id,
                                  COALESCE(NULLIF(trim(new.raw_user_meta_data->>'nickname'), ''), 'ইউজার'),
                                      COALESCE(NULLIF(trim(new.raw_user_meta_data->>'phone'), ''), split_part(new.email, '@', 1)),
                                          new_role
                                            )
                                              ON CONFLICT (id) DO NOTHING;

                                                INSERT INTO public.wallets (user_id, balance, total_earned, total_spent)
                                                  VALUES (new.id, 0, 0, 0)
                                                    ON CONFLICT (user_id) DO NOTHING;

                                                      INSERT INTO public.presence (user_id, is_online, last_seen)
                                                        VALUES (new.id, false, now())
                                                          ON CONFLICT (user_id) DO NOTHING;

                                                            RETURN new;
                                                            END;
                                                            $function$

CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT COALESCE(auth.jwt()->>'aal' = 'aal2', false)
    AND EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin');
$function$

CREATE OR REPLACE FUNCTION public.mark_support_read(p_user uuid, p_message uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := auth.uid();
  cutoff timestamptz;
begin
  if actor is null or (actor is distinct from p_user and public.is_admin() is distinct from true) then
    raise exception 'Support access required' using errcode = '42501';
  end if;
  select created_at into cutoff from public.support_messages where id = p_message and user_id = p_user;
  if not found then return; end if;
  if actor = p_user then
    update public.support_threads set user_seen_at = cutoff where user_id = p_user and (user_seen_at is null or user_seen_at < cutoff);
  else
    update public.support_threads set admin_seen_at = cutoff where user_id = p_user and (admin_seen_at is null or admin_seen_at < cutoff);
  end if;
end;
$function$

CREATE OR REPLACE FUNCTION public.next_withdrawal_date()
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT support_private.next_payout_day((now() AT TIME ZONE 'Asia/Dhaka')::date);
$function$

CREATE OR REPLACE FUNCTION public.online_listeners()
 RETURNS TABLE(id uuid, nickname text, avatar_url text, is_busy boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT p.id,p.nickname,p.avatar_url,s.is_busy
  FROM public.profiles p JOIN public.presence s ON s.user_id=p.id
  WHERE auth.uid() IS NOT NULL AND p.role='b' AND s.is_online
    AND NOT support_private.is_blocked(p.id)
    AND support_private.presence_reachable(p.id,s.last_seen);
$function$

CREATE OR REPLACE FUNCTION public.online_listeners_by_media()
 RETURNS TABLE(id uuid, nickname text, avatar_url text, is_busy boolean, accepts_audio boolean, accepts_video boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT p.id,p.nickname,p.avatar_url,(s.is_busy OR EXISTS (SELECT 1 FROM support_private.call_answer_reservations r WHERE r.listener_id=p.id AND r.hold_until>clock_timestamp())),s.accepts_audio,s.accepts_video
  FROM public.profiles p JOIN public.presence s ON s.user_id=p.id
  WHERE auth.uid() IS NOT NULL AND p.role='b' AND s.is_online AND (s.accepts_audio OR s.accepts_video)
    AND NOT support_private.is_blocked(p.id)
    AND support_private.presence_reachable(p.id,s.last_seen);
$function$

CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                            BEGIN
                                                              IF NEW.role IS DISTINCT FROM OLD.role
                                                                   AND NOT public.is_admin()
                                                                        AND auth.role() IS DISTINCT FROM 'service_role'
                                                                          THEN
                                                                              RAISE EXCEPTION 'Only admins may change profile roles'
                                                                                    USING ERRCODE = '42501';
                                                                                      END IF;

                                                                                        RETURN NEW;
                                                                                        END;
                                                                                        $function$

CREATE OR REPLACE FUNCTION public.reject_topup(p_request_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required'; END IF;

  UPDATE topup_requests SET status = 'rejected'
    WHERE id = p_request_id AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'Pending request not found'; END IF;
END;
$function$

CREATE OR REPLACE FUNCTION public.request_call(p_listener_id uuid, p_media_type text DEFAULT 'video'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_caller uuid := auth.uid();
  v_request_id uuid;
begin
  if v_caller is null then raise exception 'Authentication required'; end if;
  if p_media_type not in ('audio','video') then raise exception 'Invalid call type'; end if;
  if v_caller = p_listener_id then raise exception 'Cannot call yourself'; end if;
  if not exists (select 1 from profiles where id = v_caller and role = 'a') then
    raise exception 'Only callers can start calls';
  end if;
  if not exists (
    select 1 from profiles p join presence pr on pr.user_id = p.id
    where p.id = p_listener_id and p.role = 'b'
      and pr.is_online = true and pr.is_busy = false
  ) then raise exception 'Listener is not available'; end if;
  if exists (
    select 1 from call_requests
    where caller_id = v_caller and status = 'pending'
  ) then raise exception 'You already have a pending request'; end if;

  insert into call_requests(caller_id, listener_id, status, media_type)
  values (v_caller, p_listener_id, 'pending', p_media_type)
  returning id into v_request_id;
  return v_request_id;
end;
$function$

CREATE OR REPLACE FUNCTION public.request_payout(p_coins integer, p_method text, p_account_number text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  actor uuid := auth.uid();
  request_id uuid;
  debit_id uuid;
  account text := btrim(p_account_number);
BEGIN
  IF actor IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = actor AND role = 'b') THEN
    RAISE EXCEPTION 'Listener access required' USING ERRCODE = '42501';
  END IF;
  IF support_private.is_blocked(actor) THEN RAISE EXCEPTION 'Account blocked' USING ERRCODE = '42501'; END IF;
  IF p_coins IS NULL OR p_coins < 100 OR p_method IS NULL OR p_method NOT IN ('bkash','nagad','rocket')
    OR account IS NULL OR account !~ '^[0-9]{6,20}$' THEN RAISE EXCEPTION 'Invalid withdrawal request'; END IF;

  UPDATE public.wallets SET balance = balance - p_coins, updated_at = now()
    WHERE user_id = actor AND balance >= p_coins;
  IF NOT FOUND THEN RAISE EXCEPTION 'Insufficient balance'; END IF;
  INSERT INTO public.payout_requests (user_id, coins, method, account_number)
    VALUES (actor, p_coins, p_method, account) RETURNING id INTO request_id;
  INSERT INTO public.transactions (user_id, amount, type, description)
    VALUES (actor, -p_coins, 'payout', 'উত্তোলনের রিকোয়েস্ট') RETURNING id INTO debit_id;
  UPDATE public.payout_requests SET reserved_transaction_id=debit_id WHERE id=request_id;
  RETURN request_id;
END;
$function$

CREATE OR REPLACE FUNCTION public.respond_call(p_request_id uuid, p_accept boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_listener uuid := auth.uid();
  v_request call_requests%rowtype;
  v_call_id uuid;
begin
  if v_listener is null then raise exception 'Authentication required'; end if;
  select * into v_request from call_requests
   where id = p_request_id for update;
  if not found or v_request.listener_id <> v_listener then
    raise exception 'Call request not found';
  end if;
  if v_request.status <> 'pending' then raise exception 'Request is no longer pending'; end if;

  if not p_accept then
    update call_requests set status = 'rejected' where id = p_request_id;
    return null;
  end if;

  if not exists (select 1 from profiles where id = v_listener and role = 'b') then
    raise exception 'Only listeners can accept calls';
  end if;
  update presence set is_busy = true
    where user_id = v_listener and is_online = true and is_busy = false;
  if not found then raise exception 'Listener is not available'; end if;

  update call_requests set status = 'accepted' where id = p_request_id;
  insert into calls(call_request_id, caller_id, listener_id)
  values (p_request_id, v_request.caller_id, v_listener)
  returning id into v_call_id;
  return v_call_id;
end;
$function$

CREATE OR REPLACE FUNCTION public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=auth.uid(); sid uuid:=(auth.jwt()->>'session_id')::uuid;
BEGIN
  IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM auth.sessions WHERE id=sid AND user_id=actor)
    OR support_private.is_blocked(actor) THEN
    RAISE EXCEPTION 'Session required' USING ERRCODE='42501';
  END IF;
  INSERT INTO support_private.push_subscriptions(endpoint,user_id,session_id,p256dh,auth_secret)
    VALUES (p_endpoint,actor,sid,p_p256dh,p_auth)
    ON CONFLICT(endpoint) DO UPDATE SET user_id=actor,session_id=sid,
      p256dh=EXCLUDED.p256dh,auth_secret=EXCLUDED.auth_secret,refreshed_at=now();
END;
$function$

CREATE OR REPLACE FUNCTION public.send_support_message(p_user_id uuid, p_body text, p_kind text DEFAULT 'message'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  actor uuid := auth.uid();
  message_body text := btrim(p_body);
BEGIN
  IF actor IS NULL OR (actor <> p_user_id AND NOT public.is_admin()) THEN
    RAISE EXCEPTION 'Support access required' USING ERRCODE = '42501';
  END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('message','report','withdrawal') OR
     message_body IS NULL OR length(message_body) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'Invalid support message';
  END IF;

  INSERT INTO public.support_threads (user_id, nickname)
    SELECT id, nickname FROM public.profiles WHERE id = p_user_id AND role IN ('a','b')
    ON CONFLICT (user_id) DO NOTHING;
  PERFORM 1 FROM public.support_threads WHERE user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found'; END IF;
  IF actor = p_user_id AND support_private.is_blocked(actor) THEN
    RAISE EXCEPTION 'Account blocked' USING ERRCODE = '42501';
  END IF;
  PERFORM support_private.post(p_user_id, actor, p_kind, message_body);
END;
$function$

CREATE OR REPLACE FUNCTION public.start_topup_chat(p_package_id uuid)
 RETURNS SETOF topup_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  buyer uuid := auth.uid();
  package public.coin_packages%ROWTYPE;
  request public.topup_requests%ROWTYPE;
BEGIN
  IF buyer IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = buyer AND role = 'a'
  ) THEN
    RAISE EXCEPTION 'Buyer access required';
  END IF;

  SELECT * INTO STRICT package FROM public.coin_packages
    WHERE id = p_package_id AND is_active;

  -- Serialize repeated taps and concurrent retries for the same buyer.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(buyer::text, 0));

  SELECT * INTO request FROM public.topup_requests
    WHERE user_id = buyer AND package_id = p_package_id AND status = 'pending'
    ORDER BY created_at DESC LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO public.topup_requests (user_id, package_id, package_name, amount_bdt, coins, method)
      VALUES (buyer, package.id, package.name, package.price_bdt, package.coins, NULL)
      RETURNING * INTO request;

    INSERT INTO public.topup_messages (topup_id, sender_id, body)
      VALUES (request.id, buyer, pg_catalog.format(
        'প্যাকেজ: %s | কয়েন: %s | মূল্য: ৳%s | রিকোয়েস্ট: %s',
        request.package_name, request.coins, request.amount_bdt, request.id
      ));
  END IF;

  RETURN NEXT request;
END;
$function$

CREATE OR REPLACE FUNCTION support_private.cash_close(p_id uuid, p_when timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  d public.cash_dispatches%ROWTYPE;
  elapsed int:=0;
  paid int:=0;
  free_used int:=0;
  charge bigint:=0;
  earning bigint:=0;
  available bigint;
BEGIN
  SELECT * INTO STRICT d FROM public.cash_dispatches WHERE id=p_id FOR UPDATE;
  IF d.state='closed' THEN RETURN; END IF;
  IF d.media_at IS NOT NULL THEN
    elapsed:=greatest(0,floor(extract(epoch FROM least(p_when,d.stop_at)-d.media_at))::int);
    free_used:=least(elapsed,d.free_seconds);
    paid:=elapsed-free_used;
    IF free_used > 0 THEN
      UPDATE public.daily_free_usage SET used_seconds=60,updated_at=p_when
        WHERE user_id=d.caller_id AND usage_date=(d.media_at AT TIME ZONE 'Asia/Dhaka')::date;
    END IF;
    SELECT balance_paisa INTO available FROM public.cash_wallets WHERE user_id=d.caller_id FOR UPDATE;
    paid:=least(paid::bigint,(coalesce(available,0)/d.customer_paisa)*60)::int;
    charge:=((paid+59)/60)::bigint*d.customer_paisa;
    -- Pay for free time from the platform share. Round once per call.
    earning:=((free_used::bigint+paid)*d.listener_paisa+30)/60;
    PERFORM support_private.cash_post(d.caller_id,'charge',-charge,d.id,'কল চার্জ');
    PERFORM support_private.cash_post(d.listener_id,'earning',earning,d.id,'কল থেকে আয়');
    PERFORM support_private.cash_post(NULL,'platform',charge-earning,d.id,'প্ল্যাটফর্মের অংশ');
  END IF;
  IF d.call_id IS NOT NULL THEN
    UPDATE public.calls SET ended_at=least(p_when,coalesce(d.stop_at,p_when)),duration_minutes=(elapsed+59)/60
      WHERE id=d.call_id AND ended_at IS NULL;
    UPDATE public.presence SET is_busy=false WHERE user_id=d.listener_id;
  END IF;
  UPDATE public.cash_offers SET state='closed' WHERE dispatch_id=p_id AND state='ringing';
  UPDATE public.cash_dispatches SET state='closed',paid_seconds=paid,closed_at=p_when WHERE id=p_id;
END;
$function$

CREATE OR REPLACE FUNCTION support_private.cash_post(p_user uuid, p_kind text, p_paisa bigint, p_source uuid, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF p_paisa=0 THEN RETURN; END IF;
  IF p_user IS NOT NULL THEN
    INSERT INTO public.cash_wallets(user_id) VALUES(p_user) ON CONFLICT DO NOTHING;
    UPDATE public.cash_wallets SET balance_paisa=balance_paisa+p_paisa
      WHERE user_id=p_user AND balance_paisa+p_paisa>=0;
    IF NOT FOUND THEN RAISE EXCEPTION 'Insufficient cash balance'; END IF;
  END IF;
  INSERT INTO public.cash_ledger(user_id,kind,paisa,source,note)
    VALUES(p_user,p_kind,p_paisa,p_source,p_note);
END;
$function$

CREATE OR REPLACE FUNCTION support_private.cash_reap(p_actor uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE d public.cash_dispatches%ROWTYPE;
BEGIN
  FOR d IN SELECT * FROM public.cash_dispatches
    WHERE state <> 'closed' AND (caller_id=p_actor OR listener_id=p_actor) AND (
      (state='ringing' AND expires_at<=clock_timestamp()) OR
      (state='connected' AND least(coalesce(stop_at,accepted_at+interval '45 seconds'),
        coalesce(CASE WHEN media_at IS NOT NULL THEN least(caller_seen_at,listener_seen_at)+interval '15 seconds' END,'infinity'))<=clock_timestamp()))
    ORDER BY id FOR UPDATE SKIP LOCKED
  LOOP
    PERFORM support_private.cash_close(d.id, CASE WHEN d.media_at IS NOT NULL
      THEN least(clock_timestamp(),d.stop_at,least(d.caller_seen_at,d.listener_seen_at)+interval '3 seconds')
      ELSE clock_timestamp() END);
  END LOOP;
END;
$function$

CREATE OR REPLACE FUNCTION support_private.guard_account()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  owner_id uuid;
  peer_id uuid;
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'call_requests' THEN
      IF TG_OP = 'UPDATE' AND NEW.status NOT IN ('pending', 'accepted') THEN RETURN NEW; END IF;
      owner_id := NEW.caller_id;
      peer_id := NEW.listener_id;
    WHEN 'call_signals' THEN
      owner_id := NEW.sender_id;
      peer_id := NEW.recipient_id;
    WHEN 'reports' THEN owner_id := NEW.reporter_id;
    WHEN 'presence' THEN
      IF NOT NEW.is_online THEN RETURN NEW; END IF;
      owner_id := NEW.user_id;
    WHEN 'topup_messages' THEN owner_id := NEW.sender_id;
    ELSE owner_id := NEW.user_id;
  END CASE;
  IF support_private.is_blocked(owner_id) OR support_private.is_blocked(peer_id) THEN
    RAISE EXCEPTION 'Account blocked' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$

CREATE OR REPLACE FUNCTION support_private.guard_call_answer_reservation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.state = 'connected' and old.state = 'ringing' and exists (
    select 1 from support_private.call_answer_reservations r
    where r.dispatch_id = old.id and r.hold_until > clock_timestamp() and r.listener_id <> new.listener_id
  ) then raise exception 'Call answer temporarily reserved' using errcode = '55000'; end if;
  if new.state <> 'ringing' and old.state = 'ringing' then
    delete from support_private.call_answer_reservations where dispatch_id = old.id;
  end if;
  return new;
end;
$function$

CREATE OR REPLACE FUNCTION support_private.is_blocked(p_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.support_threads WHERE user_id = p_user_id AND blocked)
      OR EXISTS (SELECT 1 FROM support_private.closed_accounts WHERE user_id = p_user_id);
$function$

CREATE OR REPLACE FUNCTION support_private.next_payout_day(p_day date)
 RETURNS date
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN extract(day FROM p_day)<=10 THEN date_trunc('month',p_day::timestamp)::date+9
    WHEN extract(day FROM p_day)<=20 THEN date_trunc('month',p_day::timestamp)::date+19
    WHEN extract(day FROM p_day)<=30 THEN least(
      date_trunc('month',p_day::timestamp)::date+29,
      (date_trunc('month',p_day::timestamp)+interval '1 month - 1 day')::date
    )
    ELSE (date_trunc('month',p_day::timestamp)+interval '1 month')::date+9
  END;
$function$

CREATE OR REPLACE FUNCTION support_private.notify_push()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE target uuid; kind text; webhook text; devices jsonb;
BEGIN
  IF TG_TABLE_NAME='cash_offers' THEN
    target:=NEW.listener_id;
    kind:=NEW.media;
  ELSE
    IF NEW.sender_id IS NOT NULL AND NEW.sender_id=NEW.user_id THEN RETURN NEW; END IF;
    target:=NEW.user_id;
    kind:='chat';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('endpoint',s.endpoint,'keys',
    jsonb_build_object('p256dh',s.p256dh,'auth',s.auth_secret))) INTO devices
    FROM (SELECT p.* FROM support_private.push_subscriptions p
      JOIN auth.sessions a ON a.id=p.session_id AND a.user_id=p.user_id
      WHERE p.user_id=target AND p.refreshed_at>now()-interval '7 days'
        AND (a.not_after IS NULL OR a.not_after>now())
      ORDER BY p.refreshed_at DESC LIMIT 5) s;
  IF devices IS NULL THEN RETURN NEW; END IF;
  SELECT decrypted_secret INTO webhook FROM vault.decrypted_secrets WHERE name='opurnota_cloudflare_push_webhook' LIMIT 1;
  IF webhook IS NULL THEN RETURN NEW; END IF;
  PERFORM net.http_post(url:='https://opurnota.app/api/push',
    body:=jsonb_build_object('kind',kind,'devices',devices,'tag',
      CASE WHEN kind='chat' THEN 'support-chat' ELSE to_jsonb(NEW)->>'dispatch_id' END),
    headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||webhook),
    timeout_milliseconds:=5500);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Push dispatch unavailable (%)',SQLSTATE;
  RETURN NEW;
END;
$function$

CREATE OR REPLACE FUNCTION support_private.post(p_user_id uuid, p_sender_id uuid, p_kind text, p_body text, p_source_key text DEFAULT NULL::text, p_created_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  message_time timestamptz := coalesce(p_created_at, clock_timestamp());
BEGIN
  INSERT INTO public.support_threads (user_id, nickname)
    SELECT id, nickname FROM public.profiles WHERE id = p_user_id AND role IN ('a','b')
    ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.support_messages (user_id, sender_id, kind, body, source_key, created_at)
    VALUES (p_user_id, p_sender_id, p_kind, p_body, p_source_key, message_time)
    ON CONFLICT (source_key) DO NOTHING;
  IF FOUND THEN
    UPDATE public.support_threads t
      SET last_message_at = greatest(t.last_message_at, message_time)
      WHERE t.user_id = p_user_id;
  END IF;
END;
$function$

CREATE OR REPLACE FUNCTION support_private.presence_reachable(p_user uuid, p_seen timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT coalesce(p_seen>now()-interval '75 seconds',false) OR EXISTS (
    SELECT 1 FROM support_private.push_subscriptions s JOIN auth.sessions a
      ON a.id=s.session_id AND a.user_id=s.user_id
    WHERE s.user_id=p_user AND s.refreshed_at>now()-interval '7 days'
      AND (a.not_after IS NULL OR a.not_after>now())
  );
$function$

CREATE OR REPLACE FUNCTION support_private.record_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  owner_id uuid;
  category text;
  summary text;
  ref text := TG_TABLE_NAME || ':' || NEW.id::text;
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'topup_requests' THEN
      owner_id := NEW.user_id;
      category := 'payment';
      IF TG_OP = 'UPDATE' THEN
        IF NEW.status = OLD.status OR NEW.status NOT IN ('approved','rejected') THEN RETURN NEW; END IF;
        ref := ref || ':' || NEW.status;
        summary := CASE WHEN NEW.status = 'approved'
          THEN format('পেমেন্ট অনুমোদিত। ওয়ালেটে %s কয়েন যোগ হয়েছে।', NEW.coins)
          ELSE 'পেমেন্ট রিকোয়েস্ট বাতিল হয়েছে।' END;
      ELSE
        summary := format('কয়েন প্যাকেজ: %s · %s কয়েন · ৳%s', coalesce(NEW.package_name, 'কয়েন'), NEW.coins, NEW.amount_bdt);
      END IF;
    WHEN 'payout_requests' THEN
      owner_id := NEW.user_id;
      category := 'withdrawal';
      summary := format('উত্তোলনের রিকোয়েস্ট: %s কয়েন।', NEW.coins);
    WHEN 'reports' THEN
      owner_id := NEW.reporter_id;
      category := 'report';
      summary := left('রিপোর্ট: ' || NEW.reason, 1000);
    WHEN 'topup_messages' THEN
      IF NEW.body LIKE 'প্যাকেজ: % | কয়েন: % | মূল্য: % | রিকোয়েস্ট: %' THEN RETURN NEW; END IF;
      SELECT user_id INTO STRICT owner_id FROM public.topup_requests WHERE id = NEW.topup_id;
      PERFORM support_private.post(owner_id, NEW.sender_id, 'message', NEW.body, ref, NEW.created_at);
      RETURN NEW;
  END CASE;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = owner_id AND role IN ('a','b')) THEN
    PERFORM support_private.post(owner_id, NULL, category, summary, ref,
      CASE WHEN TG_OP = 'INSERT' THEN NEW.created_at ELSE NULL END);
  END IF;
  RETURN NEW;
END;
$function$

CREATE OR REPLACE FUNCTION support_private.track_support_unread()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.support_threads t set
    admin_incoming_at = greatest(t.admin_incoming_at, case when new.sender_id is null or new.sender_id = new.user_id then new.created_at end),
    user_incoming_at = greatest(t.user_incoming_at, case when new.sender_id is distinct from new.user_id then new.created_at end)
  where t.user_id = new.user_id;
  return new;
end;
$function$

ALTER TABLE public.admin_verification_log ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.call_requests ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.call_requests ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.call_requests ALTER COLUMN media_type SET DEFAULT 'video'::text;
ALTER TABLE public.call_requests ALTER COLUMN status SET DEFAULT 'pending'::text;
ALTER TABLE public.call_signals ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.call_signals ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.call_signals ALTER COLUMN payload SET DEFAULT '{}'::jsonb;
ALTER TABLE public.calls ALTER COLUMN duration_minutes SET DEFAULT 0;
ALTER TABLE public.calls ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.calls ALTER COLUMN listener_coins SET DEFAULT 0;
ALTER TABLE public.calls ALTER COLUMN started_at SET DEFAULT now();
ALTER TABLE public.calls ALTER COLUMN total_coins SET DEFAULT 0;
ALTER TABLE public.cash_dispatches ALTER COLUMN caller_ready SET DEFAULT false;
ALTER TABLE public.cash_dispatches ALTER COLUMN expires_at SET DEFAULT (clock_timestamp() + '00:00:30'::interval);
ALTER TABLE public.cash_dispatches ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.cash_dispatches ALTER COLUMN listener_ready SET DEFAULT false;
ALTER TABLE public.cash_dispatches ALTER COLUMN state SET DEFAULT 'ringing'::text;
ALTER TABLE public.cash_ledger ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.cash_ledger ALTER COLUMN note SET DEFAULT ''::text;
ALTER TABLE public.cash_offers ALTER COLUMN state SET DEFAULT 'ringing'::text;
ALTER TABLE public.cash_requests ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.cash_requests ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.cash_requests ALTER COLUMN status SET DEFAULT 'pending'::text;
ALTER TABLE public.cash_wallets ALTER COLUMN balance_paisa SET DEFAULT 0;
ALTER TABLE public.coin_packages ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.coin_packages ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.coin_packages ALTER COLUMN is_active SET DEFAULT true;
ALTER TABLE public.coin_packages ALTER COLUMN sort_order SET DEFAULT 0;
ALTER TABLE public.daily_free_usage ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE public.daily_free_usage ALTER COLUMN used_seconds SET DEFAULT 0;
ALTER TABLE public.group_announcements ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.group_announcements ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.listener_work_location ALTER COLUMN shared_at SET DEFAULT now();
ALTER TABLE public.payout_requests ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.payout_requests ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.payout_requests ALTER COLUMN method SET DEFAULT 'bkash'::text;
ALTER TABLE public.payout_requests ALTER COLUMN status SET DEFAULT 'pending'::text;
ALTER TABLE public.presence ALTER COLUMN accepts_audio SET DEFAULT true;
ALTER TABLE public.presence ALTER COLUMN accepts_video SET DEFAULT true;
ALTER TABLE public.presence ALTER COLUMN is_busy SET DEFAULT false;
ALTER TABLE public.presence ALTER COLUMN is_online SET DEFAULT false;
ALTER TABLE public.presence ALTER COLUMN last_seen SET DEFAULT now();
ALTER TABLE public.profiles ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.profiles ALTER COLUMN is_verified SET DEFAULT false;
ALTER TABLE public.profiles ALTER COLUMN language SET DEFAULT 'bn'::text;
ALTER TABLE public.profiles ALTER COLUMN role SET DEFAULT 'a'::text;
ALTER TABLE public.reports ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.reports ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.reports ALTER COLUMN status SET DEFAULT 'open'::text;
ALTER TABLE public.support_messages ALTER COLUMN created_at SET DEFAULT clock_timestamp();
ALTER TABLE public.support_messages ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.support_threads ALTER COLUMN blocked SET DEFAULT false;
ALTER TABLE public.topup_messages ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.topup_messages ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.topup_requests ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.topup_requests ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.topup_requests ALTER COLUMN method SET DEFAULT 'bkash'::text;
ALTER TABLE public.topup_requests ALTER COLUMN status SET DEFAULT 'pending'::text;
ALTER TABLE public.transactions ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.transactions ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.wallets ALTER COLUMN balance SET DEFAULT 0;
ALTER TABLE public.wallets ALTER COLUMN total_earned SET DEFAULT 0;
ALTER TABLE public.wallets ALTER COLUMN total_spent SET DEFAULT 0;
ALTER TABLE public.wallets ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE support_private.account_action_log ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE support_private.account_suspension_events ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE support_private.agora_configs ALTER COLUMN activated_at SET DEFAULT clock_timestamp();
ALTER TABLE support_private.call_meter ALTER COLUMN caller_connected SET DEFAULT false;
ALTER TABLE support_private.call_meter ALTER COLUMN listener_connected SET DEFAULT false;
ALTER TABLE support_private.cash_bonuses ALTER COLUMN source SET DEFAULT gen_random_uuid();
ALTER TABLE support_private.cash_rate_history ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE support_private.closed_accounts ALTER COLUMN temporary SET DEFAULT false;
ALTER TABLE support_private.group_messages ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE support_private.group_messages ALTER COLUMN recipient_count SET DEFAULT 0;
ALTER TABLE support_private.legacy_cash_conversion ALTER COLUMN converted_at SET DEFAULT now();
ALTER TABLE support_private.legacy_cash_conversion ALTER COLUMN source SET DEFAULT gen_random_uuid();
ALTER TABLE support_private.manual_credit_log ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE support_private.payout_review_log ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE support_private.push_subscriptions ALTER COLUMN refreshed_at SET DEFAULT now();
CREATE OR REPLACE VIEW public.listener_directory AS  SELECT id,
    nickname,
    role,
    avatar_url
   FROM profiles
  WHERE (role = 'b'::text);;
CREATE OR REPLACE VIEW public.public_listener_profiles AS  SELECT id,
    nickname,
    avatar_url
   FROM profiles
  WHERE (role = 'b'::text);;
CREATE TRIGGER cash_offer_push AFTER INSERT ON public.cash_offers FOR EACH ROW EXECUTE FUNCTION support_private.notify_push();
CREATE TRIGGER guard_call_answer_reservation BEFORE UPDATE OF state ON public.cash_dispatches FOR EACH ROW EXECUTE FUNCTION support_private.guard_call_answer_reservation();
CREATE TRIGGER prevent_profile_role_escalation BEFORE UPDATE OF role ON public.profiles FOR EACH ROW EXECUTE FUNCTION prevent_profile_role_escalation();
CREATE TRIGGER support_guard_calls BEFORE INSERT OR UPDATE ON public.call_requests FOR EACH ROW EXECUTE FUNCTION support_private.guard_account();
CREATE TRIGGER support_guard_legacy_chat BEFORE INSERT ON public.topup_messages FOR EACH ROW EXECUTE FUNCTION support_private.guard_account();
CREATE TRIGGER support_guard_presence BEFORE INSERT OR UPDATE OF is_online ON public.presence FOR EACH ROW EXECUTE FUNCTION support_private.guard_account();
CREATE TRIGGER support_guard_reports BEFORE INSERT ON public.reports FOR EACH ROW EXECUTE FUNCTION support_private.guard_account();
CREATE TRIGGER support_guard_signals BEFORE INSERT ON public.call_signals FOR EACH ROW EXECUTE FUNCTION support_private.guard_account();
CREATE TRIGGER support_guard_topups BEFORE INSERT ON public.topup_requests FOR EACH ROW EXECUTE FUNCTION support_private.guard_account();
CREATE TRIGGER support_guard_withdrawals BEFORE INSERT ON public.payout_requests FOR EACH ROW EXECUTE FUNCTION support_private.guard_account();
CREATE TRIGGER support_message_push AFTER INSERT ON public.support_messages FOR EACH ROW EXECUTE FUNCTION support_private.notify_push();
CREATE TRIGGER support_record_legacy_chat AFTER INSERT ON public.topup_messages FOR EACH ROW EXECUTE FUNCTION support_private.record_request();
CREATE TRIGGER support_record_reports AFTER INSERT ON public.reports FOR EACH ROW EXECUTE FUNCTION support_private.record_request();
CREATE TRIGGER support_record_topups AFTER INSERT OR UPDATE OF status ON public.topup_requests FOR EACH ROW EXECUTE FUNCTION support_private.record_request();
CREATE TRIGGER support_record_withdrawals AFTER INSERT ON public.payout_requests FOR EACH ROW EXECUTE FUNCTION support_private.record_request();
CREATE TRIGGER support_track_unread AFTER INSERT ON public.support_messages FOR EACH ROW EXECUTE FUNCTION support_private.track_support_unread();
