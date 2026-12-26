DO $m$
DECLARE old text := convert_from(decode('e0a689e0a6a4e0a78de0a6a4e0a78be0a6b2e0a6a8e0a787e0a6b020e0a69fe0a6bee0a695e0a6be20e0a6aae0a6bee0a6a0e0a6bee0a6a8e0a78b20e0a6b9e0a79fe0a787e0a69be0a787e0a5a4','hex'),'UTF8');
        d text; n text;
BEGIN
  d := pg_get_functiondef('public.admin_review_cash(uuid,text,text,text)'::regprocedure);
  n := replace(d, 'support_private.paid_msg(r.paisa,r.method,r.account,reference,now())', quote_literal(old));
  IF n <> d THEN EXECUTE n; END IF;
  d := pg_get_functiondef('public.admin_payout_mark_paid(uuid,text,text)'::regprocedure);
  n := replace(d, 'support_private.paid_msg(r.paisa, r.method, r.account_number, reference, now())', quote_literal(old));
  IF n <> d THEN EXECUTE n; END IF;
END $m$;
DROP FUNCTION IF EXISTS support_private.paid_msg(bigint,text,text,text,timestamptz);
