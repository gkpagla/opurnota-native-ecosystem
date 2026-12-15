import { useEffect, useState } from 'react';
import { useApp } from '../auth';
import { useNav } from '../nav';
import { type PolicyDoc, type PolicyText } from '../policy-text';
import { LegalReading } from './LegalReading';
import { Card, LinkText, P, Screen } from '../ui';

export const policyLabels: Record<PolicyDoc, string> = {
  terms: 'শর্তাবলি',
  privacy: 'গোপনীয়তা নীতি',
  refund: 'টাকা ফেরত নীতি',
};

const PLACEHOLDERS: Record<PolicyDoc, PolicyText> = {
  terms: { title: policyLabels.terms, paragraphs: [], isDemo: true, version: null },
  privacy: { title: policyLabels.privacy, paragraphs: [], isDemo: true, version: null },
  refund: { title: policyLabels.refund, paragraphs: [], isDemo: true, version: null },
};

/**
 * Terms / Privacy / Refund from the admin-edited V3 policy store (public.v3_public_policy, works
 * without login). Until that RPC exists or something is published, the bundled demo text shows
 * with a demo notice. Same behaviour as the website policy pages.
 */
export function PolicyScreen({ doc }: { doc: PolicyDoc }) {
  const nav = useNav();
  const { supabase } = useApp();
  const [policy, setPolicy] = useState<PolicyText>(PLACEHOLDERS[doc]);
  const [date, setDate] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setPolicy(PLACEHOLDERS[doc]);
    setDate(null);
    void supabase.rpc('v3_public_policy', { p_doc: doc }).then(({ data, error }) => {
      const row = Array.isArray(data) ? data[0] : data;
      if (!active || error || !row || typeof row.body_bn !== 'string') return;
      setDate(typeof row.updated_at === 'string' && !Number.isNaN(Date.parse(row.updated_at)) ? row.updated_at : null);
      setPolicy({
        title: row.title_bn,
        paragraphs: row.body_bn.split(/\n{2,}/).map((p: string) => p.trim()).filter(Boolean),
        isDemo: row.is_demo === true,
        version: typeof row.version === 'number' ? row.version : null,
      });
    });
    return () => { active = false; };
  }, [doc, supabase]);

  return (
    <Screen title={policy.title} onBack={() => nav.back()}>
      <LegalReading title={policyLabels[doc]} version={policy.isDemo ? null : policy.version} date={date}>
        {policy.isDemo ? <P soft>আইনজীবী-পর্যালোচিত লেখা প্রকাশিত হলে এখানে দেখা যাবে।</P>
          : policy.paragraphs.map((p, i) => <P key={i}>{p}</P>)}
      </LegalReading>
      <Card>
        {(Object.keys(policyLabels) as PolicyDoc[]).filter((d) => d !== doc).map((d) => (
          <LinkText key={d} label={policyLabels[d]} onPress={() => nav.push({ name: 'policy', doc: d })} />
        ))}
        <LinkText label="নিরাপত্তা নির্দেশনা" onPress={() => nav.push({ name: 'safety' })} />
      </Card>
    </Screen>
  );
}

