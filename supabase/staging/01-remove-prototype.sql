-- First staging build only. The staging project (pvizxlcggtmvzicrrjev) started as an old empty prototype
-- (profiles, wallets, coin_packages ...). Remove it so the live schema reference can load cleanly.
-- Stops if any prototype table holds user data (coin_packages only had 4 seed rows).
DO $$
DECLARE t text; n bigint;
BEGIN
  IF current_database() <> 'postgres' THEN RAISE EXCEPTION 'unexpected database'; END IF;
  FOREACH t IN ARRAY ARRAY['profiles','wallets','transactions','call_requests','calls','payout_requests','reports','presence','daily_free_usage'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('SELECT count(*) FROM public.%I', t) INTO n;
      IF n > 0 THEN RAISE EXCEPTION 'public.% has % rows; refusing to remove', t, n; END IF;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM auth.users) THEN RAISE EXCEPTION 'auth.users is not empty; refusing'; END IF;
END $$;
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP TABLE IF EXISTS public.daily_free_usage, public.presence, public.reports, public.payout_requests,
  public.calls, public.call_requests, public.transactions, public.coin_packages, public.wallets, public.profiles CASCADE;
DROP FUNCTION IF EXISTS public.consume_daily_free_seconds CASCADE;
DROP FUNCTION IF EXISTS public.handle_new_user CASCADE;
