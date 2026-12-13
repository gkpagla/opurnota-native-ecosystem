-- Opurnota V3: Terms / Privacy / Refund pages edited from the admin panel (GK 2026-12-14).
-- * Seeds DEMO text for terms, privacy and refund as unpublished drafts marked is_demo. The demo text is
--   built only from sentences already on the live website (About, Safety, Wallet) and GK's platform rules.
--   It is NOT legal text. GK pastes the lawyer-reviewed text in the admin panel later.
-- * Demo drafts can never be published, so they never trigger user consent or the Terms version.
-- * Website and apps read v3_public_policy(doc): latest published version, or the demo draft (flagged
--   is_demo) when nothing is published yet. Readable without login so the pages work before sign-up.
-- * Admin: v3_admin_policies() list, v3_admin_policy_version() read, existing v3_admin_save_policy /
--   v3_admin_publish_policy write (audit log + reason). All need settings.manage (see 007).
-- No live table or function is touched. SANDBOX ONLY until GK approves.

BEGIN;

ALTER TABLE growth.policy_documents ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE growth.policy_documents ADD CONSTRAINT policy_demo_never_published CHECK (NOT (is_demo AND published_at IS NOT NULL));
ALTER TABLE growth.policy_documents ADD CONSTRAINT policy_body_size CHECK (char_length(body_bn) <= 100000 AND char_length(btrim(title_bn)) BETWEEN 1 AND 200);

INSERT INTO growth.policy_documents(doc, version, title_bn, body_bn, audience, is_demo)
SELECT v.doc, COALESCE((SELECT max(d.version) FROM growth.policy_documents d WHERE d.doc = v.doc), 0) + 1,
       v.title_bn, v.body_bn, ARRAY['a','b'], true
  FROM (VALUES
  ('terms', 'শর্তাবলী (ডেমো)',
   'ডেমো খসড়া: এটি চূড়ান্ত আইনি লেখা নয়। আইনজীবী-পর্যালোচিত শর্তাবলী অ্যাডমিন প্যানেল থেকে এখানে বসানো হবে।' || E'\n\n' ||
   'অপূর্ণতা বন্ধুত্বপূর্ণ অডিও ও ভিডিও কথোপকথনের একটি অনলাইন প্ল্যাটফর্ম। এখানে অতিথি মনোযোগী শ্রোতার সঙ্গে নিজের গল্প ও অনুভূতি ভাগ করতে পারেন।' || E'\n\n' ||
   'এই সেবা চিকিৎসা, রোগ নির্ণয় বা পেশাদার থেরাপি প্রদান করে না।' || E'\n\n' ||
   'শুধুমাত্র ১৮ বছর বা তার বেশি বয়সীরা অ্যাকাউন্ট খুলতে পারবেন।' || E'\n\n' ||
   'যৌনসেবা, অশ্লীল আচরণ, হয়রানি, প্রতারণা ও ব্ল্যাকমেইল নিষিদ্ধ। যেকোনো সময় সেশন শেষ করতে পারবেন। সমস্যায় অ্যাপের সাপোর্টে জানান।' || E'\n\n' ||
   'সেশনের আগে বর্তমান ফি দেখুন। সব ফি টাকায় দেখানো ও কাটা হয়। কোনো মানসিক ফলাফল বা আয়ের নিশ্চয়তা দেওয়া হয় না।' || E'\n\n' ||
   'নীতিমালা লঙ্ঘনের অভিযোগ যাচাই সাপেক্ষে সংশ্লিষ্ট অ্যাকাউন্ট সীমিত, সাময়িক স্থগিত অথবা স্থায়ীভাবে বন্ধ করা হতে পারে।'),
  ('privacy', 'গোপনীয়তা নীতি (ডেমো)',
   'ডেমো খসড়া: এটি চূড়ান্ত আইনি লেখা নয়। আইনজীবী-পর্যালোচিত গোপনীয়তা নীতি অ্যাডমিন প্যানেল থেকে এখানে বসানো হবে।' || E'\n\n' ||
   'আপনার ফোন নম্বর গোপন রাখা হয়, অন্য ব্যবহারকারী তা দেখতে পান না।' || E'\n\n' ||
   'নিজের পিন, পাসওয়ার্ড, OTP, ব্যাংক তথ্য বা পরিচয়পত্র অন্য ব্যবহারকারীকে দেবেন না।' || E'\n\n' ||
   'অনুমতি ছাড়া অন্যের কথোপকথন রেকর্ড বা প্রকাশ করবেন না।' || E'\n\n' ||
   'আইনসম্মত বৈধ অনুরোধ পেলে প্রয়োজনীয় তথ্য কর্তৃপক্ষকে দেওয়া হতে পারে।'),
  ('refund', 'টাকা ফেরত নীতি (ডেমো)',
   'ডেমো খসড়া: এটি চূড়ান্ত আইনি লেখা নয়। আইনজীবী-পর্যালোচিত টাকা ফেরত নীতি অ্যাডমিন প্যানেল থেকে এখানে বসানো হবে।' || E'\n\n' ||
   'সব হিসাব টাকায় হয়। সেশন শুরুর আগে ফি দেখানো হয়।' || E'\n\n' ||
   'অতিথি নিজে আগে সেশন শেষ করলে বাকি সময়ের টাকা ফেরত হয় না।' || E'\n\n' ||
   'শ্রোতা, সিস্টেম বা যাচাই করা কারিগরি সমস্যার কারণে সেশন বন্ধ হলে না-ব্যবহৃত অংশ ফেরত দেওয়া হতে পারে।' || E'\n\n' ||
   'আয় উত্তোলনের রিকোয়েস্ট পাঠালে টাকা ব্যবহারযোগ্য ব্যালেন্স থেকে কেটে রাখা হবে। অ্যাডমিন বাতিল করলে ফেরত পাবেন।' || E'\n\n' ||
   'বুকিং চালু হলে: বুকিং কনফার্ম হওয়ার পর অতিথি বাতিল করতে পারবেন না। শ্রোতা ৫ মিনিটের মধ্যে না এলে অতিথি পুরো টাকা ফেরত পাবেন। অতিথি না এলে টাকা ফেরত হবে না। যাচাই করা কারণে অ্যাডমিন বাতিল করলে পুরো টাকা ফেরত।')
  ) AS v(doc, title_bn, body_bn);

-- Demo drafts can never be published (owner must paste and publish real text).
CREATE OR REPLACE FUNCTION public.v3_admin_publish_policy(p_doc text, p_version integer, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin('settings.manage'); why text := growth.require_reason(p_reason);
BEGIN
  IF EXISTS (SELECT 1 FROM growth.policy_documents WHERE doc = p_doc AND version = p_version AND is_demo) THEN
    RAISE EXCEPTION 'demo_cannot_publish' USING ERRCODE = '22023';
  END IF;
  UPDATE growth.policy_documents SET published_at = now() WHERE doc = p_doc AND version = p_version AND published_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_a_draft' USING ERRCODE = '22023'; END IF;
  PERFORM growth.audit(admin_id, 'policy.publish', p_doc || ':' || p_version, why, '{}'::jsonb);
END $$;

-- Public read for website/app pages. Published text wins; demo draft is shown only while nothing is published.
CREATE FUNCTION public.v3_public_policy(p_doc text)
RETURNS TABLE(doc text, version integer, title_bn text, body_bn text, is_demo boolean, published_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT d.doc, d.version, d.title_bn, d.body_bn, d.is_demo, d.published_at
    FROM growth.policy_documents d
   WHERE d.doc = p_doc AND p_doc IN ('community','terms','privacy','refund','listener_agreement')
     AND (d.published_at IS NOT NULL OR d.is_demo)
   ORDER BY (d.published_at IS NOT NULL) DESC, d.version DESC
   LIMIT 1
$$;

CREATE FUNCTION public.v3_admin_policies()
RETURNS TABLE(doc text, version integer, title_bn text, audience text[], is_demo boolean, body_chars integer,
              published_at timestamptz, created_at timestamptz, created_by uuid, is_live boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin('settings.manage');
BEGIN
  RETURN QUERY
    SELECT d.doc, d.version, d.title_bn, d.audience, d.is_demo, char_length(d.body_bn), d.published_at, d.created_at, d.created_by,
           d.published_at IS NOT NULL AND d.version = (SELECT max(d2.version) FROM growth.policy_documents d2
                                                         WHERE d2.doc = d.doc AND d2.published_at IS NOT NULL)
      FROM growth.policy_documents d
     ORDER BY d.doc, d.version DESC;
END $$;

CREATE FUNCTION public.v3_admin_policy_version(p_doc text, p_version integer)
RETURNS TABLE(doc text, version integer, title_bn text, body_bn text, audience text[], is_demo boolean, published_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE admin_id uuid := growth.require_admin('settings.manage');
BEGIN
  RETURN QUERY SELECT d.doc, d.version, d.title_bn, d.body_bn, d.audience, d.is_demo, d.published_at
                 FROM growth.policy_documents d WHERE d.doc = p_doc AND d.version = p_version;
END $$;

COMMIT;
