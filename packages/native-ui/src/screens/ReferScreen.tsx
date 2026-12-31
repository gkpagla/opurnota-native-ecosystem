import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { useSignedIn } from '../auth';
import { count, formatDateTime, taka } from '../format';
import { cleanCode, referError, referLink, type ReferHistoryRow, type ReferInfo } from '../refer';
import { useReferralLink } from '../referral-links';
import { Banner, Button, Card, Field, H2, LinkText, P, Row, Screen } from '../ui';

/** GK may drop the monthly example; set to false to hide it. */
const SHOW_MONTHLY_EXAMPLE = true;

async function copyOrShare(text: string) {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
    await navigator.clipboard.writeText(text);
    return 'copied' as const;
  }
  await Share.share({ message: text });
  return 'shared' as const;
}

/** "রেফার করে আয়": my link(s), who brought me (fixed), my bonus history, how the bonus works. Never shows the platform's income. */
export function ReferScreen() {
  const { supabase } = useSignedIn();
  const pending = useReferralLink();
  const [info, setInfo] = useState<ReferInfo | null>(null);
  const [history, setHistory] = useState<ReferHistoryRow[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [code, setCode] = useState(pending.code);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (pending.code) setCode(pending.code); }, [pending.code]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const mine = await supabase.rpc('refer_my');
      if (mine.error) throw mine.error;
      setInfo(mine.data as ReferInfo);
      const rows = await supabase.rpc('refer_history', { p_offset: 0 });
      if (!rows.error && Array.isArray(rows.data)) { setHistory(rows.data as ReferHistoryRow[]); setMore((rows.data as unknown[]).length >= 50); }
    } catch { setError('তথ্য পাওয়া যায়নি। আবার চেষ্টা করুন।'); }
    finally { setLoading(false); }
  }, [supabase]);
  useEffect(() => { void load(); }, [load]);

  async function loadMore() {
    const rows = await supabase.rpc('refer_history', { p_offset: history.length });
    if (!rows.error && Array.isArray(rows.data)) { setHistory((h) => [...h, ...(rows.data as ReferHistoryRow[])]); setMore((rows.data as unknown[]).length >= 50); }
  }

  async function share(kind: 'guest' | 'listener') {
    if (!info) return;
    const link = referLink(info.code, kind);
    const text = kind === 'guest'
      ? `অপূর্ণতায় কথা বলুন, মন হালকা করুন। এই লিংক থেকে অ্যাকাউন্ট খুলুন:\n${link}`
      : `অপূর্ণতায় শ্রোতা হিসেবে যোগ দিন। এই লিংক থেকে অ্যাকাউন্ট খুলুন:\n${link}`;
    try { const r = await copyOrShare(text); setNotice(r === 'copied' ? 'লিংক কপি হয়েছে।' : ''); }
    catch { setError('লিংক পাঠানো যায়নি। আবার চেষ্টা করুন।'); }
  }

  async function claim() {
    setBusy(true); setError(''); setNotice('');
    const { error: e } = await supabase.rpc('refer_claim', { p_code: cleanCode(code), p_via: 'menu' });
    setBusy(false);
    if (e) { setError(referError(e)); return; }
    setCode(''); await pending.clear(); setNotice('রেফার যুক্ত হয়েছে।'); await load();
  }

  const listener = info?.role === 'b';

  return <Screen title="রেফার করে আয়" onRefresh={() => void load()} refreshing={loading}>
    {error ? <Banner text={error} /> : null}
    {notice ? <Banner tone="success" text={notice} /> : null}
    {!info ? <Button label="আবার চেষ্টা করুন" busy={loading} onPress={() => void load()} /> : !info.enabled ? <Card><P soft>রেফার সিস্টেম এখন বন্ধ আছে।</P></Card> : <>
      <Card dark>
        <P light small>আজকের রেফার আয়</P>
        <H2 light>{taka(info.today_paisa)}</H2>
        <Row left="এই মাস" right={taka(info.month_paisa)} />
        <Row left="মোট আয়" right={taka(info.total_paisa)} />
        <Row left={listener ? 'গেস্ট এনেছেন' : 'বন্ধু এনেছেন'} right={`${count(info.guests)} জন`} />
        {listener ? <Row left="শ্রোতা এনেছেন" right={`${count(info.listeners)} জন`} /> : null}
      </Card>
      <>
        <Card>
          <H2>{listener ? 'গেস্ট আনুন' : 'বন্ধুকে আমন্ত্রণ জানান'}</H2>
          <P bold>{referLink(info.code, 'guest').replace('https://', '')}</P>
          <Button label={Platform.OS === 'web' ? 'লিংক কপি করুন' : 'লিংক পাঠান'} onPress={() => void share('guest')} />
          <P soft small>লিংক থেকে অ্যাকাউন্ট খুললেই রেফার নিজে থেকে যুক্ত হয়। কোড লিখতে হয় না। ব্যাকআপ কোড: {info.code}</P>
        </Card>
        {listener ? <Card>
          <H2>শ্রোতা আনুন</H2>
          <P bold>{referLink(info.code, 'listener').replace('https://', '')}</P>
          <Button label={Platform.OS === 'web' ? 'লিংক কপি করুন' : 'লিংক পাঠান'} variant="outline" onPress={() => void share('listener')} />
          <P soft small>এই লিংক শ্রোতা রেজিস্ট্রেশনের পাতা খোলে। গেস্টের লিংক আর শ্রোতার লিংকে একই কোড।</P>
        </Card> : null}

        <Card>
          <H2>কীভাবে আয় হবে?</H2>
          {listener ? <>
            <P><P bold>গেস্ট আনলে:</P> তিনি সেশন নিলে, শ্রোতার পেমেন্টের পর প্ল্যাটফর্মের কাছে যা থাকে, তার <P bold>১০% আপনি পাবেন।</P></P>
            <P><P bold>শ্রোতা আনলে:</P> তিনি সেশনে কথা বললে, তার পেমেন্টের পর প্ল্যাটফর্মের কাছে যা থাকে, তার <P bold>১০% আপনি পাবেন।</P> তার আয় থেকে কিছু কাটা হবে না।</P>
          </> : <P>আপনার আনা গেস্ট সেশন নিলে, শ্রোতার পেমেন্ট দেওয়ার পর প্ল্যাটফর্মের কাছে যা থাকে, তার <P bold>১০% আপনি পাবেন।</P> আজীবন।</P>}
          <P><P bold>উদাহরণ:</P> {listener ? 'প্ল্যাটফর্মের কাছে' : 'শ্রোতার পেমেন্টের পর প্ল্যাটফর্মের কাছে'} ৳৫০০ থাকলে, আপনি পাবেন <P bold>৳৫০।</P></P>
          {SHOW_MONTHLY_EXAMPLE ? <P>আপনার আনা মানুষদের সেশন থেকে মাসে প্ল্যাটফর্মের কাছে ৳৫,০০,০০০ থাকলে, আপনার মাসিক আয় <P bold>৳৫০,০০০।</P></P> : null}
          <P soft small>এটি শুধু একটি উদাহরণ। নিয়ম বা রেট বদলালে এই আয়ও বদলাতে পারে। পেইড মেসেজ ও ফ্রি সেশনে কোনো আয় নেই। আজীবন, এক স্তর।</P>
        </Card>

        <Card>
          <H2>কে আপনাকে এনেছেন</H2>
          {info.referrer ? <>
            <Row left={info.referrer.name} sub={`${formatDateTime(info.referrer.since)} থেকে`} />
            <P soft small>একবার যুক্ত হলে এটি বদলানো বা সরানো যায় না। ভুল হলে অ্যাডমিনকে জানান।</P>
          </> : info.can_set ? <>
            <Field label="রেফার কোড (৬ ডিজিট)" value={code} onChangeText={(v) => setCode(cleanCode(v))} keyboardType="number-pad" maxLength={6} />
            <P soft small>সতর্কতা: কোড একবার দিলে আর বদলানো যাবে না। শুধু নতুন অ্যাকাউন্টে কোড দেওয়া যায়।</P>
            <Button label="কোড যোগ করুন" busy={busy} disabled={code.length !== 6} onPress={() => void claim()} />
          </> : <P soft>কেউ আপনাকে রেফার করেননি।</P>}
        </Card>

        <Card><P soft small>{listener ? 'রেফারের আয় সঙ্গে সঙ্গে আপনার মূল ওয়ালেটে যোগ হয়। অন্য আয়ের মতোই সাধারণ নিয়মে উত্তোলন করা যায়।' : 'রেফারের আয় সঙ্গে সঙ্গে আপনার মূল ব্যালেন্সে যোগ হয়। আলাদা কোনো রিকোয়েস্ট লাগে না। সেশনে খরচ করতে পারবেন।'}</P></Card>
      </>
      <Card>
        <H2>রেফার আয়ের ইতিহাস</H2>
        {history.length === 0 ? <P soft>এখনো কোনো রেফার আয় হয়নি।</P> : history.map((h) =>
          <Row key={h.id} left={`${h.name ?? 'ব্যবহারকারী'} · ${h.role === 'b' ? 'শ্রোতা' : 'গেস্ট'}`}
            sub={`${formatDateTime(h.at)}${h.reversed ? ' · ফেরত নেওয়া হয়েছে' : ''}`} right={h.reversed ? '৳০' : `+${taka(h.paisa)}`} />)}
        {more ? <LinkText label="আরও দেখুন" onPress={() => void loadMore()} /> : null}
        <P soft small>কার মাধ্যমে, কবে, কত টাকা পেয়েছেন এখানে থাকে।</P>
      </Card>
    </>}
  </Screen>;
}

/** Safety net: if the code from an invite link could not be linked at registration (network), try again once the app is open. */
export function ReferAutoClaim() {
  const { supabase } = useSignedIn();
  const pending = useReferralLink();
  const clearRef = useRef(pending.clear);
  clearRef.current = pending.clear;
  const saved = pending.code;
  useEffect(() => {
    if (!saved) return undefined;
    let alive = true;
    const timer = setTimeout(() => {
      void supabase.rpc('refer_claim', { p_code: saved, p_via: 'link' }).then(async ({ error }) => {
        if (!alive) return;
        if (!error || /refer_/.test(error.message ?? '')) await clearRef.current();
      }, () => undefined);
    }, 4000);
    return () => { alive = false; clearTimeout(timer); };
  }, [supabase, saved]);
  return null;
}
