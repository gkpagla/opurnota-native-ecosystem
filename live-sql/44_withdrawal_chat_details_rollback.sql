-- Restores the short message and the old cash_request body.
DELETE FROM public.support_messages WHERE source_key LIKE 'cash_request_details:%';
DO $m$
DECLARE d text := pg_get_functiondef('public.cash_request(uuid,text,bigint,text,text)'::regprocedure); n text;
BEGIN
  n := regexp_replace(d, 'CASE WHEN p_kind=''deposit'' THEN (format\(''[^'']*'',round\(p_paisa::numeric/100,2\)\)) ELSE support_private\.withdrawal_msg\(.*?\) END', '\1');
  IF n = d THEN RAISE EXCEPTION 'nothing to roll back'; END IF;
  EXECUTE n;
END $m$;
DO $m$
DECLARE d text := pg_get_functiondef('public.payout_request(uuid,uuid,bigint)'::regprocedure); n text;
BEGIN
  n := regexp_replace(d, 'support_private\.withdrawal_msg\(p_paisa, acc\.method, acc\.account_number, support_private\.next_payout_day\(payout_private\.today\(\)\)\)',
    'format(''উত্তোলনের রিকোয়েস্ট: ৳%s'', round(p_paisa::numeric / 100, 2))');
  IF n <> d THEN EXECUTE n; END IF;
END $m$;
DROP FUNCTION IF EXISTS support_private.withdrawal_msg(bigint,text,text,date);
