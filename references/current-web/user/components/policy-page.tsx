'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { DEMO_POLICIES, type PolicyDoc, type PolicyText } from '@/lib/policy-text';

// Shows Terms / Privacy / Refund from the admin-edited V3 policy store (public.v3_public_policy).
// Until that RPC exists, or nothing is published yet, the bundled DEMO text is shown with a demo notice.
export function PolicyPage({ doc }: { doc: PolicyDoc }) {
  const [policy, setPolicy] = useState<PolicyText>(DEMO_POLICIES[doc]);

  useEffect(() => {
    let active = true;
    void supabase.rpc('v3_public_policy', { p_doc: doc }).then(({ data, error }) => {
      const row = Array.isArray(data) ? data[0] : null;
      if (!active || error || !row || typeof row.body_bn !== 'string') return;
      setPolicy({
        title: row.title_bn,
        paragraphs: row.body_bn.split(/\n{2,}/).map((p: string) => p.trim()).filter(Boolean),
        isDemo: row.is_demo === true,
        version: typeof row.version === 'number' ? row.version : null,
      });
    });
    return () => { active = false; };
  }, [doc]);

  return (
    <main className="mx-auto max-w-2xl space-y-5 p-6 text-slate-800">
      <h1 className="text-3xl font-bold">{policy.title}</h1>
      {policy.isDemo && (
        <p role="note" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          এটি ডেমো লেখা। চূড়ান্ত লেখা শীঘ্রই প্রকাশ করা হবে।
        </p>
      )}
      {policy.paragraphs.map((p, i) => <p key={i} className="whitespace-pre-line">{p}</p>)}
      {!policy.isDemo && policy.version !== null && <p className="text-xs text-slate-500">সংস্করণ {policy.version}</p>}
      <nav aria-label="নীতিমালা" className="flex flex-wrap gap-4 text-sm text-teal-700 underline">
        <Link href="/terms">শর্তাবলী</Link>
        <Link href="/privacy">গোপনীয়তা নীতি</Link>
        <Link href="/refund">টাকা ফেরত নীতি</Link>
        <Link href="/safety">নিরাপত্তা নির্দেশনা</Link>
        <Link href="/about">অপূর্ণতা সম্পর্কে</Link>
      </nav>
    </main>
  );
}
