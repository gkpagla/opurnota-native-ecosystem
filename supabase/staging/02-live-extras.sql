-- Pieces of the live setup that the schema reference (public/support_private only) does not export.
-- New sign-ups get a profile, wallet and presence row, as on live (function comes from the reference).
-- Named opurnota_on_auth_user_created because the old prototype trigger keeps the usual name on staging
-- (postgres cannot remove it; its function is a no-op now).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'auth.users'::regclass
                 AND tgfoid = 'public.handle_new_user()'::regprocedure) THEN
    CREATE TRIGGER opurnota_on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
  END IF;
END $$;
-- Realtime tables the apps and web subscribe to.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['call_signals','cash_dispatches','cash_offers','cash_rates','cash_requests','cash_wallets','presence','support_messages','support_threads'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename=t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
