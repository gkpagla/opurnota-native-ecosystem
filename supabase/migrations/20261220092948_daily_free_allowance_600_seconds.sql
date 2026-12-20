-- Increase the daily free call allowance to 600 seconds (Asia/Dhaka).
-- Preserve existing billing and first-session consumption rules.
ALTER TABLE public.daily_free_usage DROP CONSTRAINT daily_free_usage_used_seconds_check;
ALTER TABLE public.daily_free_usage ADD CONSTRAINT daily_free_usage_used_seconds_check CHECK (used_seconds BETWEEN 0 AND 600);

CREATE OR REPLACE FUNCTION public.cash_confirm_call(p_call uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE d public.cash_dispatches%ROWTYPE; actor uuid:=auth.uid(); started timestamptz; free_left int; balance bigint; offer_deadline timestamptz;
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
  IF d.free_offer_id IS NOT NULL THEN
    offer_deadline := support_private.guest_free_offer_deadline(d.caller_id,d.free_offer_id,started);
    IF offer_deadline <= started THEN
      PERFORM support_private.cash_close(d.id,started);
      RETURN started;
    END IF;
    UPDATE public.cash_dispatches SET media_at=started, free_seconds=0,
      stop_at=coalesce(offer_deadline,started+interval '100 years')
      WHERE id=d.id RETURNING stop_at INTO d.stop_at;
    RETURN d.stop_at;
  END IF;
  INSERT INTO public.daily_free_usage(user_id,usage_date,used_seconds)
    VALUES(d.caller_id,(started AT TIME ZONE 'Asia/Dhaka')::date,0) ON CONFLICT DO NOTHING;
  SELECT greatest(0,600-used_seconds) INTO STRICT free_left FROM public.daily_free_usage
    WHERE user_id=d.caller_id AND usage_date=(started AT TIME ZONE 'Asia/Dhaka')::date FOR UPDATE;
  SELECT balance_paisa INTO balance FROM public.cash_wallets WHERE user_id=d.caller_id;
  UPDATE public.cash_dispatches SET media_at=started,free_seconds=free_left,
    stop_at=started+make_interval(secs=>free_left+(coalesce(balance,0)/d.customer_paisa)::double precision*60)
  WHERE id=d.id RETURNING stop_at INTO d.stop_at;
  RETURN d.stop_at;
END;
$function$;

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
  offer uuid;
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
  SELECT greatest(0,600-used_seconds) INTO free_left FROM public.daily_free_usage
    WHERE user_id=actor AND usage_date=(now() AT TIME ZONE 'Asia/Dhaka')::date;
  SELECT balance_paisa INTO balance FROM public.cash_wallets WHERE user_id=actor;
  SELECT id INTO offer FROM support_private.guest_free_offers
    WHERE stopped_at IS NULL AND starts_at <= clock_timestamp() AND ends_at > clock_timestamp() AND mode IN (p_media,'both')
    ORDER BY starts_at DESC LIMIT 1;
  IF offer IS NULL AND coalesce(free_left,600)=0 AND coalesce(balance,0)<rate.customer_paisa THEN RAISE EXCEPTION 'Insufficient cash balance'; END IF;
  INSERT INTO public.cash_dispatches(caller_id,media,customer_paisa,listener_paisa,free_offer_id)
    VALUES(actor,p_media,rate.customer_paisa,rate.listener_paisa,offer) RETURNING * INTO d;
  INSERT INTO public.cash_offers(dispatch_id,listener_id,caller_id,media,expires_at)
    SELECT d.id,p.id,actor,p_media,d.expires_at FROM public.presence presence
      JOIN public.profiles p ON p.id=presence.user_id
    WHERE p.role='b' AND presence.is_online AND NOT presence.is_busy
      AND (CASE p_media WHEN 'audio' THEN presence.accepts_audio WHEN 'video' THEN presence.accepts_video ELSE false END) AND NOT EXISTS (SELECT 1 FROM support_private.call_answer_reservations r WHERE r.listener_id=p.id AND r.hold_until>clock_timestamp())
      AND support_private.presence_reachable(presence.user_id,presence.last_seen) AND NOT support_private.is_blocked(p.id) AND NOT safety.is_blocked_pair_media(actor, p.id, p_media)
      AND NOT growth.on_break(p.id);
  IF NOT FOUND THEN RAISE EXCEPTION 'No listener available'; END IF;
  RETURN d.id;
END;
$function$;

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
  SELECT greatest(0,600-used_seconds) INTO free_seconds FROM public.daily_free_usage
    WHERE user_id=session_call.caller_id AND usage_date=(start_time AT TIME ZONE 'Asia/Dhaka')::date;
  SELECT balance INTO available_coins FROM public.wallets WHERE user_id=session_call.caller_id;
  UPDATE support_private.call_meter
    SET media_started_at=start_time, stop_at=start_time + make_interval(secs => coalesce(free_seconds,600)::double precision + (coalesce(available_coins,0)/10)::double precision*60)
    WHERE call_id=p_call_id RETURNING stop_at INTO meter.stop_at;
  RETURN meter.stop_at;
END;
$function$;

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

                                                                            v_consume := LEAST(p_seconds, 600 - v_used);

                                                                              UPDATE public.daily_free_usage
                                                                                SET used_seconds = used_seconds + v_consume,
                                                                                      updated_at = NOW()
                                                                                        WHERE user_id = v_user
                                                                                            AND usage_date = v_date;

                                                                                              RETURN QUERY
                                                                                                SELECT v_consume, 600 - v_used - v_consume;
                                                                                                END;
                                                                                                $function$;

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
    SELECT greatest(0,600-used_seconds) INTO STRICT free_left FROM public.daily_free_usage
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
$function$;

CREATE OR REPLACE FUNCTION public.native_start_direct_call(p_media text, p_expected_paisa integer, p_listener uuid)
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
  offer uuid;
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
  SELECT greatest(0,600-used_seconds) INTO free_left FROM public.daily_free_usage
    WHERE user_id=actor AND usage_date=(now() AT TIME ZONE 'Asia/Dhaka')::date;
  SELECT balance_paisa INTO balance FROM public.cash_wallets WHERE user_id=actor;
  SELECT id INTO offer FROM support_private.guest_free_offers
    WHERE stopped_at IS NULL AND starts_at <= clock_timestamp() AND ends_at > clock_timestamp() AND mode IN (p_media,'both')
    ORDER BY starts_at DESC LIMIT 1;
  IF offer IS NULL AND coalesce(free_left,600)=0 AND coalesce(balance,0)<rate.customer_paisa THEN RAISE EXCEPTION 'Insufficient cash balance'; END IF;
  INSERT INTO public.cash_dispatches(caller_id,media,customer_paisa,listener_paisa,free_offer_id)
    VALUES(actor,p_media,rate.customer_paisa,rate.listener_paisa,offer) RETURNING * INTO d;
  INSERT INTO public.cash_offers(dispatch_id,listener_id,caller_id,media,expires_at)
    SELECT d.id,p.id,actor,p_media,d.expires_at FROM public.presence presence
      JOIN public.profiles p ON p.id=presence.user_id
    WHERE p.id=p_listener AND p.role='b' AND presence.is_online AND NOT presence.is_busy
      AND (CASE p_media WHEN 'audio' THEN presence.accepts_audio WHEN 'video' THEN presence.accepts_video ELSE false END) AND NOT EXISTS (SELECT 1 FROM support_private.call_answer_reservations r WHERE r.listener_id=p.id AND r.hold_until>clock_timestamp())
      AND support_private.presence_reachable(presence.user_id,presence.last_seen) AND NOT support_private.is_blocked(p.id) AND NOT safety.is_blocked_pair_media(actor, p.id, p_media)
      AND NOT growth.on_break(p.id);
  IF NOT FOUND THEN RAISE EXCEPTION 'No listener available'; END IF;
  RETURN d.id;
END;
$function$;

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
    IF d.free_offer_id IS NOT NULL THEN
      earning:=(elapsed::bigint*d.listener_paisa+30)/60;
    ELSE
    free_used:=least(elapsed,d.free_seconds);
    paid:=elapsed-free_used;
    IF free_used > 0 THEN
      UPDATE public.daily_free_usage SET used_seconds=600,updated_at=p_when
        WHERE user_id=d.caller_id AND usage_date=(d.media_at AT TIME ZONE 'Asia/Dhaka')::date;
    END IF;
    SELECT balance_paisa INTO available FROM public.cash_wallets WHERE user_id=d.caller_id FOR UPDATE;
    paid:=least(paid::bigint,(coalesce(available,0)/d.customer_paisa)*60)::int;
    charge:=((paid+59)/60)::bigint*d.customer_paisa;
    -- Pay for free time from the platform share. Round once per call.
    earning:=((free_used::bigint+paid)*d.listener_paisa+30)/60;
    END IF;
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
  UPDATE public.cash_dispatches SET state='closed',paid_seconds=paid,closed_at=p_when,
    free_offer_seconds=CASE WHEN d.free_offer_id IS NOT NULL THEN elapsed END WHERE id=p_id;
END;
$function$;

