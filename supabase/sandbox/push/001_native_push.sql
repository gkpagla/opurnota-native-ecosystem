-- Native app incoming-session push (Android FCM). SANDBOX ONLY.
-- Applying this to production needs the owner's explicit OK: it adds a trigger on the live
-- table public.cash_offers and replaces the live function support_private.presence_reachable
-- (one added OR branch, so listeners with a signed-in app count as reachable like web push).
-- No money, billing, wallet or dispatch rule changes.

CREATE SCHEMA IF NOT EXISTS native_push;
REVOKE ALL ON SCHEMA native_push FROM PUBLIC, anon, authenticated;

CREATE TABLE native_push.devices (
  token text PRIMARY KEY CHECK (length(token) BETWEEN 20 AND 4096),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  app text NOT NULL CHECK (app IN ('listener', 'guest')),
  platform text NOT NULL CHECK (platform IN ('android')),
  refreshed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX native_push_devices_user ON native_push.devices(user_id);
ALTER TABLE native_push.devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON native_push.devices FROM PUBLIC, anon, authenticated;

-- Same session rule as the live save_push_subscription: tied to the signed-in auth session,
-- so signing out (session ends) stops ringing even if the app never unregisters.
CREATE FUNCTION public.native_push_register(p_token text, p_app text, p_platform text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := auth.uid(); sid uuid := (auth.jwt()->>'session_id')::uuid;
BEGIN
  IF actor IS NULL OR NOT EXISTS (SELECT 1 FROM auth.sessions WHERE id = sid AND user_id = actor)
     OR support_private.is_blocked(actor) THEN
    RAISE EXCEPTION 'Session required' USING ERRCODE = '42501';
  END IF;
  -- A token already held by another user can only be taken over once that user's session on
  -- the device has ended (e.g. they signed out on this phone without the app unregistering).
  INSERT INTO native_push.devices(token, user_id, session_id, app, platform)
    VALUES (p_token, actor, sid, p_app, p_platform)
    ON CONFLICT (token) DO UPDATE SET user_id = actor, session_id = sid, app = EXCLUDED.app,
      platform = EXCLUDED.platform, refreshed_at = now()
    WHERE native_push.devices.user_id = actor OR NOT EXISTS (
      SELECT 1 FROM auth.sessions a WHERE a.id = native_push.devices.session_id
        AND a.user_id = native_push.devices.user_id AND (a.not_after IS NULL OR a.not_after > now()));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Device registered to another account' USING ERRCODE = '42501';
  END IF;
END $$;

CREATE FUNCTION public.native_push_unregister(p_token text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  DELETE FROM native_push.devices WHERE token = p_token AND user_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.native_push_register(text, text, text), public.native_push_unregister(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.native_push_register(text, text, text), public.native_push_unregister(text) TO authenticated;

-- Live devices of a user (signed-in session, refreshed in the last 30 days).
CREATE FUNCTION native_push.live_tokens(p_user uuid)
RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT d.token FROM native_push.devices d JOIN auth.sessions a ON a.id = d.session_id AND a.user_id = d.user_id
   WHERE d.user_id = p_user AND d.refreshed_at > now() - interval '30 days'
     AND (a.not_after IS NULL OR a.not_after > now())
   ORDER BY d.refreshed_at DESC LIMIT 5;
$$;

-- New request for a listener -> Edge Function `native-push` sends a high-priority FCM data message.
-- Also when an offer closes, so a phone that is still ringing stops.
CREATE FUNCTION native_push.notify_offer()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE url text; secret text; tokens jsonb;
BEGIN
  IF TG_OP = 'UPDATE' AND NOT (OLD.state = 'ringing' AND NEW.state = 'closed') THEN RETURN NEW; END IF;
  SELECT jsonb_agg(t) INTO tokens FROM native_push.live_tokens(NEW.listener_id) t;
  IF tokens IS NULL THEN RETURN NEW; END IF;
  SELECT decrypted_secret INTO url FROM vault.decrypted_secrets WHERE name = 'opurnota_native_push_url' LIMIT 1;
  SELECT decrypted_secret INTO secret FROM vault.decrypted_secrets WHERE name = 'opurnota_native_push_secret' LIMIT 1;
  IF url IS NULL OR secret IS NULL THEN RETURN NEW; END IF;
  PERFORM net.http_post(
    url := url,
    body := jsonb_build_object(
      'type', CASE WHEN TG_OP = 'INSERT' THEN 'incoming_session' ELSE 'session_closed' END,
      'dispatch_id', NEW.dispatch_id, 'media', NEW.media,
      'expires_at_ms', (extract(epoch FROM NEW.expires_at) * 1000)::bigint,
      'tokens', tokens),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secret),
    timeout_milliseconds := 4000);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Native push unavailable (%)', SQLSTATE;
  RETURN NEW;
END $$;

CREATE TRIGGER cash_offer_native_push AFTER INSERT OR UPDATE OF state ON public.cash_offers
FOR EACH ROW EXECUTE FUNCTION native_push.notify_offer();

-- Token cleanup for the Edge Function (FCM says the token is gone). Service role only.
CREATE FUNCTION public.native_push_forget_tokens(p_tokens text[])
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  DELETE FROM native_push.devices WHERE token = ANY(p_tokens);
$$;
REVOKE ALL ON FUNCTION public.native_push_forget_tokens(text[]), native_push.live_tokens(uuid), native_push.notify_offer() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.native_push_forget_tokens(text[]) TO service_role;

-- A listener with a signed-in native app is reachable like one with web push (live rule: 75 s
-- heartbeat OR a push channel). Same body as live, plus the native device branch.
CREATE OR REPLACE FUNCTION support_private.presence_reachable(p_user uuid, p_seen timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(p_seen > now() - interval '75 seconds', false) OR EXISTS (
    SELECT 1 FROM support_private.push_subscriptions s JOIN auth.sessions a
      ON a.id = s.session_id AND a.user_id = s.user_id
    WHERE s.user_id = p_user AND s.refreshed_at > now() - interval '7 days'
      AND (a.not_after IS NULL OR a.not_after > now())
  ) OR EXISTS (SELECT 1 FROM native_push.live_tokens(p_user));
$$;
