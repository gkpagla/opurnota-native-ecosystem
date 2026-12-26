-- Withdrawal request chat message now carries amount, method, account and payment date.
-- Only the message text changes: no amount, balance, status or ledger change.
-- Rollback: live-sql/44_withdrawal_chat_details_rollback.sql
BEGIN;
CREATE OR REPLACE FUNCTION support_private.withdrawal_msg(p_paisa bigint, p_method text, p_account text, p_due date)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO '' AS $f$
  SELECT E'উত্তোলনের রিকোয়েস্ট পাওয়া গেছে\nপরিমাণ: ৳' || round(p_paisa::numeric/100,2)
    || E'\n' || CASE p_method WHEN 'bkash' THEN 'বিকাশ' WHEN 'nagad' THEN 'নগদ' WHEN 'rocket' THEN 'রকেট' WHEN 'bank' THEN 'ব্যাংক' ELSE coalesce(p_method,'') END
    || ': ' || coalesce(p_account,'')
    || E'\nপেমেন্টের তারিখ: ' || coalesce(extract(day FROM p_due)::int || ' ' ||
       (ARRAY['জানুয়ারি','ফেব্রুয়ারি','মার্চ','এপ্রিল','মে','জুন','জুলাই','আগস্ট','সেপ্টেম্বর','অক্টোবর','নভেম্বর','ডিসেম্বর'])[extract(month FROM p_due)::int]
       || ' ' || extract(year FROM p_due)::int, '-');
$f$;

DO $m$
DECLARE d text := pg_get_functiondef('public.cash_request(uuid,text,bigint,text,text)'::regprocedure); n text;
BEGIN
  IF position('withdrawal_msg' IN d)>0 THEN RETURN; END IF; -- already applied
  n := regexp_replace(d, '(format\(''[^'']*'',round\(p_paisa::numeric/100,2\)\))',
    'CASE WHEN p_kind=''deposit'' THEN \1 ELSE support_private.withdrawal_msg(p_paisa,p_method,account_number,(SELECT r.due_on FROM public.cash_requests r WHERE r.id=p_id)) END');
  IF n = d OR position('withdrawal_msg' IN n)=0 THEN RAISE EXCEPTION 'cash_request body not as expected'; END IF;
  EXECUTE n;
END $m$;

DO $m$
DECLARE d text := pg_get_functiondef('public.payout_request(uuid,uuid,bigint)'::regprocedure); n text;
BEGIN
  IF position('withdrawal_msg' IN d)>0 THEN RETURN; END IF; -- already applied
  n := regexp_replace(d, 'format\(''[^'']*'', round\(p_paisa::numeric / 100, 2\)\)',
    'support_private.withdrawal_msg(p_paisa, acc.method, acc.account_number, support_private.next_payout_day(payout_private.today()))');
  IF n = d OR position('withdrawal_msg' IN n)=0 THEN RAISE EXCEPTION 'payout_request body not as expected'; END IF;
  EXECUTE n;
END $m$;

-- One-time: one NEW chat message per open (pending) withdrawal, with its own source_key
-- (second run adds nothing). Old short lines stay. The admin "new message" push trigger is
-- switched off only inside this transaction so GK does not get 21 pushes; users still get theirs.
ALTER TABLE public.support_messages DISABLE TRIGGER admin_push_support_message;
SELECT support_private.post(r.user_id, NULL, 'withdrawal',
  support_private.withdrawal_msg(r.paisa, r.method, r.account, r.due_on),
  'cash_request_details:'||r.id::text)
FROM public.cash_requests r
WHERE r.kind='withdrawal' AND r.status='pending'
UNION ALL
SELECT support_private.post(q.listener_id, NULL, 'withdrawal',
  support_private.withdrawal_msg(q.paisa, q.method, q.account_number, q.due_on),
  'cash_request_details:'||q.id::text)
FROM payout.requests q
WHERE q.status IN ('pending','approved');
ALTER TABLE public.support_messages ENABLE TRIGGER admin_push_support_message;
COMMIT;
