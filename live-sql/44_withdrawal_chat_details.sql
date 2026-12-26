-- Withdrawal request chat message now carries amount, method, account and payment date.
-- Only the message text changes: no amount, balance, status or ledger change.
-- Rollback: live-sql/44_withdrawal_chat_details_rollback.sql
CREATE OR REPLACE FUNCTION support_private.withdrawal_msg(p_paisa bigint, p_method text, p_account text, p_due date)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO '' AS $f$
  SELECT E'উত্তোলনের রিকোয়েস্ট পাওয়া গেছে\nপরিমাণ: ৳' || round(p_paisa::numeric/100,2)
    || E'\n' || CASE p_method WHEN 'bkash' THEN 'বিকাশ' WHEN 'nagad' THEN 'নগদ' WHEN 'rocket' THEN 'রকেট' ELSE coalesce(p_method,'') END
    || ': ' || coalesce(p_account,'')
    || E'\nপেমেন্টের তারিখ: ' || coalesce(extract(day FROM p_due)::int || ' ' ||
       (ARRAY['জানুয়ারি','ফেব্রুয়ারি','মার্চ','এপ্রিল','মে','জুন','জুলাই','আগস্ট','সেপ্টেম্বর','অক্টোবর','নভেম্বর','ডিসেম্বর'])[extract(month FROM p_due)::int]
       || ' ' || extract(year FROM p_due)::int, '-');
$f$;

DO $m$
DECLARE d text := pg_get_functiondef('public.cash_request(uuid,text,bigint,text,text)'::regprocedure); n text;
BEGIN
  n := regexp_replace(d, '(format\(''[^'']*'',round\(p_paisa::numeric/100,2\)\))',
    'CASE WHEN p_kind=''deposit'' THEN \1 ELSE support_private.withdrawal_msg(p_paisa,p_method,account_number,(SELECT r.due_on FROM public.cash_requests r WHERE r.id=p_id)) END');
  IF n = d OR position('withdrawal_msg' IN n)=0 THEN RAISE EXCEPTION 'cash_request body not as expected'; END IF;
  EXECUTE n;
END $m$;

-- One-time: open (pending) withdrawals get the same details. Edits the existing chat line
-- in place (no new push, no duplicate); safe to run twice (only touches the old short text).
UPDATE public.support_messages m
SET body = support_private.withdrawal_msg(r.paisa, r.method, r.account, r.due_on)
FROM public.cash_requests r
WHERE r.kind='withdrawal' AND r.status='pending'
  AND m.source_key = 'cash_request:'||r.id::text
  AND m.kind='withdrawal' AND m.sender_id IS NULL AND position(chr(10) IN m.body)=0;
