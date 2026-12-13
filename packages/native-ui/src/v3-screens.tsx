import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSignedIn } from './auth';
import { count, taka } from './format';
import { colors } from './theme';
import { Banner, Button, Card, Chip, Field, H2, P, Row } from './ui';
import { isMissingRpc, useV3, v3ErrorText } from './v3';

// ------------------------------------------------------------------ consent (D10)

type Policy = { doc: string; version: number; title_bn: string; body_bn: string; accepted: boolean };

/** Shows published policies the user has not accepted yet, before the rest of the app (D10). */
export function ConsentGate({ children }: { children: ReactNode }) {
  const { supabase, signOut } = useSignedIn();
  const { available } = useV3();
  const insets = useSafeAreaInsets();
  const [pending, setPending] = useState<Policy[] | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!available) { setPending([]); return; }
    const required = await supabase.rpc('v3_consent_required');
    if (required.error || !Array.isArray(required.data) || required.data.length === 0) { setPending([]); return; }
    const docs = new Set((required.data as { doc: string; version: number }[]).map((r) => `${r.doc}:${r.version}`));
    const current = await supabase.rpc('v3_current_policies');
    const rows = Array.isArray(current.data) ? (current.data as Policy[]) : [];
    setPending(rows.filter((p) => docs.has(`${p.doc}:${p.version}`) && !p.accepted));
  }, [supabase, available]);
  useEffect(() => { void load(); }, [load]);

  if (!pending || pending.length === 0) return <>{children}</>;

  const accept = async () => {
    setBusy(true); setError('');
    for (const p of pending) {
      const { error: e } = await supabase.rpc('v3_accept_policy', { p_doc: p.doc, p_version: p.version, p_age_confirmed: true });
      if (e) { setError(v3ErrorText(e)); setBusy(false); return; }
    }
    setBusy(false);
    await load();
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        <H2>নীতিমালা হালনাগাদ হয়েছে</H2>
        <P soft small>চালিয়ে যেতে নিচের নীতিমালা পড়ে সম্মতি দিন।</P>
        {pending.map((p) => (
          <Card key={`${p.doc}:${p.version}`}>
            <H2>{p.title_bn}</H2>
            <P small>{p.body_bn}</P>
          </Card>
        ))}
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: agreed }} onPress={() => setAgreed(!agreed)} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <View style={{ width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colors.brandDark, backgroundColor: agreed ? colors.brandDark : 'transparent' }} />
          <Text style={{ color: colors.text, flex: 1 }}>আমার বয়স ১৮ বছর বা তার বেশি, এবং আমি নীতিমালা পড়ে সম্মত হয়েছি।</Text>
        </Pressable>
        {error ? <Banner text={error} /> : null}
        <Button label="সম্মতি দিন ও চালিয়ে যান" onPress={() => void accept()} disabled={!agreed} busy={busy} />
        <Button label="বের হন" variant="outline" onPress={() => void signOut()} />
      </ScrollView>
    </View>
  );
}

// ------------------------------------------------------------------ listener Break (D3)

/** Listener Break: stays "ready" (heartbeat continues) but the server sends no requests until it ends (D3). */
export function BreakCard() {
  const { supabase } = useSignedIn();
  const { available } = useV3();
  const [state, setState] = useState<{ on: boolean; until: string | null } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!available) return;
    const { data, error: e } = await supabase.rpc('v3_my_break');
    if (e) { if (isMissingRpc(e)) setState(null); return; }
    const row = (Array.isArray(data) ? data[0] : data) as { on_break?: boolean; until?: string | null } | undefined;
    setState({ on: Boolean(row?.on_break), until: row?.until ?? null });
  }, [supabase, available]);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load]);

  if (!available || !state) return null;
  const set = async (on: boolean, minutes?: number) => {
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('v3_set_break', { p_on: on, p_minutes: minutes ?? null });
    if (e) setError(v3ErrorText(e));
    await load();
    setBusy(false);
  };
  const left = state.until ? Math.max(0, Math.ceil((Date.parse(state.until) - Date.now()) / 60_000)) : null;

  return (
    <Card>
      <H2>বিরতি</H2>
      {state.on ? (
        <>
          <P bold>{left !== null ? `বিরতিতে আছেন · আরও প্রায় ${count(left)} মিনিট` : 'বিরতিতে আছেন'}</P>
          <P soft small>বিরতিতে নতুন সেশন রিকোয়েস্ট আসবে না। অ্যাপ খোলা রাখলে আপনি প্রস্তুত থাকবেন।</P>
          <Button label="বিরতি শেষ করুন" onPress={() => void set(false)} busy={busy} />
        </>
      ) : (
        <>
          <P soft small>কিছুক্ষণ সেশন নিতে না চাইলে বিরতি নিন। সময় শেষে নিজে থেকেই আবার রিকোয়েস্ট আসবে।</P>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {[15, 30, 60].map((m) => <Chip key={m} label={`${count(m)} মিনিট`} active={false} onPress={() => void set(true, m)} />)}
          </View>
        </>
      )}
      {error ? <Banner text={error} /> : null}
    </Card>
  );
}

// ------------------------------------------------------------------ listener categories

/** Listener picks service categories (shown to guests as tags). */
export function CategoryEditor() {
  const { supabase } = useSignedIn();
  const { flag, categories } = useV3();
  const [selected, setSelected] = useState<string[]>([]);
  const [primary, setPrimary] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const on = flag('categories.listener_profile_tags');

  useEffect(() => {
    if (!on) return;
    void supabase.rpc('v3_my_categories').then(({ data }) => {
      const rows = Array.isArray(data) ? (data as { category_id: string; is_primary: boolean }[]) : [];
      setSelected(rows.map((r) => r.category_id));
      setPrimary(rows.find((r) => r.is_primary)?.category_id ?? null);
    });
  }, [supabase, on]);

  if (!on || categories.length === 0) return null;
  const toggle = (id: string) => {
    setNotice('');
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
    if (primary === id) setPrimary(null);
  };
  const save = async () => {
    setBusy(true); setError(''); setNotice('');
    const { error: e } = await supabase.rpc('v3_set_my_categories', { p_category_ids: selected, p_primary: primary && selected.includes(primary) ? primary : null });
    setBusy(false);
    if (e) setError(v3ErrorText(e)); else setNotice('বিষয় সেভ হয়েছে।');
  };

  return (
    <Card>
      <H2>আমার আলাপের বিষয়</H2>
      <P soft small>অতিথিরা এগুলো দেখে আপনাকে খুঁজে পাবেন। একটি চাপ দিয়ে বাছুন, আবার চাপ দিলে প্রধান বিষয় হবে।</P>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {categories.map((c) => {
          const isOn = selected.includes(c.id);
          return <Chip key={c.id} label={(primary === c.id ? '★ ' : '') + c.label_bn} active={isOn}
            onPress={() => (isOn && primary !== c.id ? setPrimary(c.id) : toggle(c.id))} />;
        })}
      </View>
      {error ? <Banner text={error} /> : null}
      {notice ? <Banner tone="success" text={notice} /> : null}
      <Button label="সেভ করুন" onPress={() => void save()} busy={busy} />
    </Card>
  );
}

// ------------------------------------------------------------------ session topic (D2)

/** Guest picks a topic while the request is out. Every ready listener still gets the request (D2). */
export function TopicPicker({ dispatchId }: { dispatchId: string }) {
  const { supabase } = useSignedIn();
  const { flag, categories } = useV3();
  const [picked, setPicked] = useState<string | null>(null);
  if (!flag('categories.guest_discovery_filter') || categories.length === 0) return null;
  const pick = async (id: string) => {
    setPicked(id);
    const { error } = await supabase.rpc('v3_set_session_topic', { p_dispatch_id: dispatchId, p_category_id: id });
    if (error) setPicked(null);
  };
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: '#E2E8F0', textAlign: 'center' }}>কী নিয়ে কথা বলতে চান? (ঐচ্ছিক)</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
        {categories.map((c) => <Chip key={c.id} label={c.label_bn} active={picked === c.id} onPress={() => void pick(c.id)} />)}
      </View>
    </View>
  );
}

/** Listener sees the guest's topic on the incoming request. */
export function useSessionTopic(dispatchId: string | null) {
  const { supabase } = useSignedIn();
  const { available } = useV3();
  const [topic, setTopic] = useState<string | null>(null);
  useEffect(() => {
    setTopic(null);
    if (!available || !dispatchId) return;
    let alive = true;
    const load = () => void supabase.rpc('v3_session_topic', { p_dispatch_id: dispatchId }).then(({ data }) => {
      const row = (Array.isArray(data) ? data[0] : null) as { label_bn?: string } | null;
      if (alive && row?.label_bn) setTopic(row.label_bn);
    });
    load();
    const t = setInterval(load, 3000);
    return () => { alive = false; clearInterval(t); };
  }, [supabase, available, dispatchId]);
  return topic;
}

// ------------------------------------------------------------------ guest list extras

/** Category tags and Break state for the guest's listener list. */
export function useListenerExtras(listenerIds: string[]) {
  const { supabase } = useSignedIn();
  const { available, flag } = useV3();
  const [tags, setTags] = useState<Record<string, string[]>>({});
  const [onBreak, setOnBreak] = useState<Set<string>>(new Set());
  const key = listenerIds.slice().sort().join(',');
  useEffect(() => {
    if (!available || !key) return;
    const ids = key.split(',');
    void supabase.rpc('v3_listeners_on_break', { p_listener_ids: ids }).then(({ data }) => {
      if (Array.isArray(data)) setOnBreak(new Set((data as (string | { v3_listeners_on_break: string })[]).map((x) => (typeof x === 'string' ? x : x.v3_listeners_on_break))));
    });
    if (flag('categories.guest_discovery_filter')) {
      void supabase.rpc('v3_listener_tags', { p_listener_ids: ids }).then(({ data }) => {
        if (Array.isArray(data)) setTags(Object.fromEntries((data as { listener_id: string; category_ids: string[] }[]).map((r) => [r.listener_id, r.category_ids ?? []])));
      });
    }
  }, [supabase, available, flag, key]);
  return { tags, onBreak, filterOn: flag('categories.guest_discovery_filter') };
}

// ------------------------------------------------------------------ rewards and referral (D1, D5, D11)

/** Listener reward balance: held, waiting for KYC, released to the main wallet (D1, D11). */
export function RewardsCard() {
  const { supabase } = useSignedIn();
  const { flag } = useV3();
  const centre = flag('opportunity.centre_enabled');
  const cash = flag('opportunity.cash_rewards_enabled') || flag('opportunity.referral_rewards_enabled');
  const referral = flag('opportunity.referral_rewards_enabled');
  const [sum, setSum] = useState<{ held: number; kyc: number; released: number } | null>(null);
  const [code, setCode] = useState<string | null>(null);

  useEffect(() => {
    if (!centre || !cash) return;
    void supabase.rpc('v3_my_rewards').then(({ data }) => {
      const row = (Array.isArray(data) ? data[0] : null) as { held_paisa?: number; awaiting_kyc_paisa?: number; released_paisa?: number } | null;
      if (row) setSum({ held: Number(row.held_paisa ?? 0), kyc: Number(row.awaiting_kyc_paisa ?? 0), released: Number(row.released_paisa ?? 0) });
    });
    if (referral) void supabase.rpc('v3_my_referral_code').then(({ data }) => { if (typeof data === 'string') setCode(data); });
  }, [supabase, centre, cash, referral]);

  if (!centre || !cash || !sum) return null;
  return (
    <Card>
      <H2>পুরস্কার ব্যালেন্স</H2>
      <P soft small>পুরস্কার যাচাই ও অপেক্ষার সময় শেষে একবারে মূল ওয়ালেটে যাবে।</P>
      <Row left="অপেক্ষায়" right={taka(sum.held)} />
      {sum.kyc > 0 && <Row left="KYC যাচাইয়ের অপেক্ষায়" right={taka(sum.kyc)} />}
      <Row left="ওয়ালেটে পাঠানো হয়েছে" right={taka(sum.released)} />
      {code ? <Row left="আমার রেফারেল কোড" right={code} /> : null}
    </Card>
  );
}

/** Guest enters a listener's referral code once (D5). Hidden while referral rewards are off. */
export function ReferralClaimCard() {
  const { supabase } = useSignedIn();
  const { flag } = useV3();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!flag('opportunity.referral_rewards_enabled')) return null;
  const claim = async () => {
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('v3_claim_referral', { p_code: code.trim() });
    setBusy(false);
    if (e) setError(v3ErrorText(e)); else setDone(true);
  };
  return (
    <Card>
      <H2>রেফারেল কোড</H2>
      {done ? <Banner tone="success" text="কোড যোগ হয়েছে। ধন্যবাদ!" /> : (
        <>
          <Field label="শ্রোতার দেওয়া কোড" value={code} onChangeText={setCode} autoCapitalize="characters" maxLength={20} />
          {error ? <Banner text={error} /> : null}
          <Button label="কোড দিন" onPress={() => void claim()} disabled={!code.trim()} busy={busy} />
        </>
      )}
    </Card>
  );
}
