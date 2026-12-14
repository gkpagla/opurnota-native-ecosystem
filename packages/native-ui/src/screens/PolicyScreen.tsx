import { useEffect, useState } from 'react';
import { useApp } from '../auth';
import { useNav } from '../nav';
import { DEMO_POLICIES, type PolicyDoc, type PolicyText } from '../policy-text';
import { Banner, Card, LinkText, P, Screen } from '../ui';

export const policyLabels: Record<PolicyDoc, string> = {
  terms: 'শর্তাবলী',
  privacy: 'গোপনীয়তা নীতি',
  refund: 'টাকা ফেরত নীতি',
};

/**
 * Terms / Privacy / Refund from the admin-edited V3 policy store (public.v3_public_policy, works
 * without login). Until that RPC exists or something is published, the bundled demo text shows
 * with a demo notice. Same behaviour as the website policy pages.
 */
export function PolicyScreen({ doc }: { doc: PolicyDoc }) {
  const nav = useNav();
  const { supabase } = useApp();
  const [policy, setPolicy] = useState<PolicyText>(DEMO_POLICIES[doc]);

  useEffect(() => {
    let active = true;
    setPolicy(DEMO_POLICIES[doc]);
    void supabase.rpc('v3_public_policy', { p_doc: doc }).then(({ data, error }) => {
      const row = Array.isArray(data) ? data[0] : data;
      if (!active || error || !row || typeof row.body_bn !== 'string') return;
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
      {policy.isDemo ? <Banner tone="info" text="এটি ডেমো লেখা। চূড়ান্ত লেখা শীঘ্রই প্রকাশ করা হবে।" /> : null}
      <Card>
        {policy.paragraphs.map((p, i) => <P key={i}>{p}</P>)}
        {!policy.isDemo && policy.version !== null ? <P soft small>{`সংস্করণ ${policy.version}`}</P> : null}
      </Card>
      <Card>
        {(Object.keys(policyLabels) as PolicyDoc[]).filter((d) => d !== doc).map((d) => (
          <LinkText key={d} label={policyLabels[d]} onPress={() => nav.push({ name: 'policy', doc: d })} />
        ))}
        <LinkText label="নিরাপত্তা নির্দেশনা" onPress={() => nav.push({ name: 'safety' })} />
      </Card>
    </Screen>
  );
}
