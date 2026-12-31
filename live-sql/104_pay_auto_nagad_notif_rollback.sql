drop function if exists public.pay_submit_trx(uuid,text,text,text);
-- then re-run 103 (restores try_match, trigger) and 102 (restores ingest); tables pay_auto.notifs and columns can stay.
