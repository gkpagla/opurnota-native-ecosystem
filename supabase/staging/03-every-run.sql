-- Re-runnable on every staging update.
-- Synthetic rates (same as tests/current-live-parity/rates.json) only when none are set yet; Admin can change them.
INSERT INTO public.cash_rates(media, customer_paisa, listener_paisa)
SELECT * FROM (VALUES
  ('audio', 500, 250),
  ('video', 1000, 500)) v(media, customer_paisa, listener_paisa)
WHERE NOT EXISTS (SELECT 1 FROM public.cash_rates);

-- Booking sweep every minute (booking backend). Only when pg_cron is available on the project.
DO $do$
BEGIN
  IF to_regprocedure('public.booking_sweep()') IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    RAISE NOTICE 'pg_cron not available; booking sweep not scheduled'; RETURN;
  END IF;
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.schedule('booking-sweep', '* * * * *',
    $$select set_config('request.jwt.claims','{"role":"service_role"}',true); select public.booking_sweep();$$);
END $do$;
