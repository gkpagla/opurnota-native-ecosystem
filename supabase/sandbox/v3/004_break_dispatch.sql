-- Opurnota V3: Listener Break (owner decision D3, docs/decisions/v3-decisions.md @ 74b5362).
--
-- SANDBOX ONLY. This file REPLACES two live functions, so production needs the owner's explicit
-- approval for this specific migration. Each function is the live definition from
-- tests/current-live-parity/production-schema-reference.sql with exactly one added condition:
--   cash_start_call: listeners on Break get no offer          (+ AND NOT growth.on_break(p.id))
--   cash_incoming:   a listener on Break sees no ringing offer (+ AND NOT growth.on_break(actor))
-- Billing, free time, rates and settlement are untouched. Presence heartbeat keeps running (D3).

BEGIN;

CREATE TABLE growth.listener_breaks (
  listener_id uuid PRIMARY KEY,
  started_at timestamptz NOT NULL DEFAULT now(),
  until timestamptz,                      -- NULL = until the Listener ends the Break
  CHECK (until IS NULL OR until > started_at)
);
ALTER TABLE growth.listener_breaks ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION growth.on_break(p_listener uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM growth.listener_breaks b WHERE b.listener_id = p_listener AND (b.until IS NULL OR b.until > clock_timestamp()))
$$;

-- Listener starts a Break (optional minutes, 1..240) or ends it (p_on = false).
CREATE FUNCTION public.v3_set_break(p_on boolean, p_minutes integer DEFAULT NULL)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor(); u timestamptz;
BEGIN
  IF growth.role_of(uid) <> 'b' THEN RAISE EXCEPTION 'listener_only' USING ERRCODE = '42501'; END IF;
  IF NOT p_on THEN DELETE FROM growth.listener_breaks WHERE listener_id = uid; RETURN NULL; END IF;
  IF p_minutes IS NOT NULL AND (p_minutes < 1 OR p_minutes > 240) THEN RAISE EXCEPTION 'break_minutes_1_to_240' USING ERRCODE = '22023'; END IF;
  u := CASE WHEN p_minutes IS NULL THEN NULL ELSE now() + make_interval(mins => p_minutes) END;
  INSERT INTO growth.listener_breaks(listener_id, started_at, until) VALUES (uid, now(), u)
    ON CONFLICT (listener_id) DO UPDATE SET started_at = now(), until = EXCLUDED.until;
  RETURN u;
END $$;

CREATE FUNCTION public.v3_my_break()
RETURNS TABLE(on_break boolean, until timestamptz) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := growth.actor();
BEGIN
  RETURN QUERY SELECT growth.on_break(uid), (SELECT b.until FROM growth.listener_breaks b WHERE b.listener_id = uid);
END $$;

-- Guest list: which of these listeners are on Break (display only).
CREATE FUNCTION public.v3_listeners_on_break(p_listener_ids uuid[])
RETURNS SETOF uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM growth.actor();
  RETURN QUERY SELECT x FROM unnest(COALESCE(p_listener_ids, '{}')) x WHERE growth.on_break(x);
END $$;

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
      AND support_private.presence_reachable(presence.user_id,presence.last_seen) AND NOT support_private.is_blocked(p.id)
      AND NOT growth.on_break(p.id);
  IF NOT FOUND THEN RAISE EXCEPTION 'No listener available'; END IF;
  RETURN d.id;
END;
$function$;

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
    AND expires_at>clock_timestamp() AND NOT growth.on_break(actor) ORDER BY expires_at,dispatch_id LIMIT 1;
END;
$function$;

COMMIT;
