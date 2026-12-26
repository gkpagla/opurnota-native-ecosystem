-- Paid-withdrawal chat message carries amount, method, account, transaction number and Dhaka date.
-- Only the message text changes (admin_review_cash 'paid' branch, admin_payout_mark_paid).
-- Rollback: live-sql/45_paid_withdrawal_chat_details_rollback.sql
BEGIN;
CREATE OR REPLACE FUNCTION support_private.paid_msg(p_paisa bigint, p_method text, p_account text, p_ref text, p_at timestamptz)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO '' AS $f$
  SELECT E'উত্তোলনের টাকা পাঠানো হয়েছে\nপরিমাণ: ৳' || round(p_paisa::numeric/100,2)
    || E'\n' || CASE p_method WHEN 'bkash' THEN 'বিকাশ' WHEN 'nagad' THEN 'নগদ' WHEN 'rocket' THEN 'রকেট' WHEN 'bank' THEN 'ব্যাংক' ELSE coalesce(p_method,'') END
    || ': ' || coalesce(p_account,'')
    || E'\nট্রানজেকশন নম্বর: ' || coalesce(p_ref,'-')
    || E'\nতারিখ: ' || (extract(day FROM (p_at AT TIME ZONE 'Asia/Dhaka'))::int || ' ' ||
       (ARRAY['জানুয়ারি','ফেব্রুয়ারি','মার্চ','এপ্রিল','মে','জুন','জুলাই','আগস্ট','সেপ্টেম্বর','অক্টোবর','নভেম্বর','ডিসেম্বর'])[extract(month FROM (p_at AT TIME ZONE 'Asia/Dhaka'))::int]
       || ' ' || extract(year FROM (p_at AT TIME ZONE 'Asia/Dhaka'))::int);
$f$;

DO $m$
DECLARE d text := pg_get_functiondef('public.admin_review_cash(uuid,text,text,text)'::regprocedure); n text;
BEGIN
  IF position('paid_msg' IN d)>0 THEN RETURN; END IF; -- already applied
  n := regexp_replace(d, 'WHEN ''paid'' THEN ''[^'']*''',
    'WHEN ''paid'' THEN support_private.paid_msg(r.paisa,r.method,r.account,reference,now())');
  IF n = d OR position('paid_msg' IN n)=0 THEN RAISE EXCEPTION 'admin_review_cash body not as expected'; END IF;
  EXECUTE n;
END $m$;

DO $m$
DECLARE d text := pg_get_functiondef('public.admin_payout_mark_paid(uuid,text,text)'::regprocedure); n text;
BEGIN
  IF position('paid_msg' IN d)>0 THEN RETURN; END IF; -- already applied
  n := regexp_replace(d, 'payout_private\.notify\(r\.listener_id, ''[^'']*'', ''payout_paid:''',
    'payout_private.notify(r.listener_id, support_private.paid_msg(r.paisa, r.method, r.account_number, reference, now()), ''payout_paid:''');
  IF n = d OR position('paid_msg' IN n)=0 THEN RAISE EXCEPTION 'admin_payout_mark_paid body not as expected'; END IF;
  EXECUTE n;
END $m$;
COMMIT;
