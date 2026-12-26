-- Restores the short message and the old cash_request body.
UPDATE public.support_messages m
SET body = convert_from(decode('e0a69fe0a6bee0a695e0a6bee0a6b020e0a6b0e0a6bfe0a695e0a78be0a79fe0a787e0a6b8e0a78de0a69f3a20','hex'),'UTF8') || '৳' || round(r.paisa::numeric/100,2)
FROM public.cash_requests r
WHERE r.kind='withdrawal' AND m.source_key='cash_request:'||r.id::text AND m.sender_id IS NULL AND position(chr(10) IN m.body)>0;
DO $m$
DECLARE d text := pg_get_functiondef('public.cash_request(uuid,text,bigint,text,text)'::regprocedure); n text;
BEGIN
  n := regexp_replace(d, 'CASE WHEN p_kind=''deposit'' THEN (format\(''[^'']*'',round\(p_paisa::numeric/100,2\)\)) ELSE support_private\.withdrawal_msg\(.*?\) END', '\1');
  IF n = d THEN RAISE EXCEPTION 'nothing to roll back'; END IF;
  EXECUTE n;
END $m$;
DROP FUNCTION IF EXISTS support_private.withdrawal_msg(bigint,text,text,date);
