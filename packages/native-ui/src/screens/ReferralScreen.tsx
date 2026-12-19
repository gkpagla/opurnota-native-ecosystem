import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, Share, TextInput, View } from 'react-native';
import { useReferralLink } from '../referral-links';
import { useSignedIn } from '../auth';
import { count, taka } from '../format';
import { Banner, Button, Card, Chip, ChipRow, Field, H2, P, Row, Screen } from '../ui';
import { colors } from '../theme';

type Member = { id: string; nickname: string; role: string; level: number; parent_id: string; tree_path: string };
type Entry = { id: string; created_at: string; amount_paisa: number; status: string; level: number };
type Dashboard = { enabled: boolean; indirect_enabled: boolean; direct_bps: number; indirect_bps: number; lifetime: boolean; code: string | null; parent: string | null; members: Member[]; entries: Entry[]; held_paisa: number; released_paisa: number };
const status: Record<string, string> = { held: 'যাচাইয়ের অপেক্ষায়', released: 'ওয়ালেটে যোগ হয়েছে', reversed: 'বাতিল' };
const date = (value: string) => new Date(value).toLocaleDateString('bn-BD', { timeZone: 'Asia/Dhaka' });

export function ReferralScreen() {
  const { supabase, profile } = useSignedIn();
  const [data, setData] = useState<Dashboard>();
  const [inviteRole, setInviteRole] = useState<'a' | 'b'>();
  const linkInput = useRef<ComponentRef<typeof TextInput>>(null);
  const [tab, setTab] = useState('overview');
  const referralLink = useReferralLink();
  const [code, setCode] = useState(referralLink.code);
  useEffect(() => { if (referralLink.code) setCode(referralLink.code); }, [referralLink.code]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [direct, setDirect] = useState('10');
  const [indirect, setIndirect] = useState('50');
  const [net, setNet] = useState('1000');
  const load = useCallback(async () => {
    setError(''); setLoading(true);
    try {
      const result = await supabase.rpc('referral_tree_dashboard');
      if (result.error) throw result.error;
      setData(result.data as Dashboard);
    } catch { setError('রেফারেলের তথ্য পাওয়া যায়নি। আবার চেষ্টা করুন।'); }
    finally { setLoading(false); }
  }, [supabase]);
  useEffect(() => { void load(); }, [load]);
  const share = async (role: 'a' | 'b') => {
    if (!data?.enabled || !data.code) return;
    try { await Share.share({ message: `অপূর্ণতায় ${role === 'a' ? 'গেস্ট' : 'শ্রোতা'} হিসেবে যোগ দিন। লিংক থেকে অ্যাপ খুলে নিবন্ধন করুন। অ্যাপ নতুন করে ইনস্টল করলে নিবন্ধনের সময় নিচের কোড দিন।\nরেফারেল কোড — ${data.code}\nhttps://opurnota.app/login?ref=${data.code}&role=${role}` }); }
    catch { setError('আমন্ত্রণ পাঠানো যায়নি। আবার চেষ্টা করুন।'); }
  };
  const showInvite = (role: 'a' | 'b') => {
    if (profile.role === 'b') setInviteRole(role);
    else void share(role);
  };
  const inviteUrl = profile.role === 'b' && data?.enabled && data.code && inviteRole
    ? `https://opurnota.app/login?ref=${encodeURIComponent(data.code)}&role=${inviteRole}`
    : '';
  const claim = async () => {
    setBusy(true); setError('');
    try {
      const result = await supabase.rpc('referral_tree_claim', { p_code: code.trim().toUpperCase() });
      if (result.error) throw result.error;
      setCode(''); await referralLink.clear(); await load();
    } catch { setError('কোড যোগ হয়নি। সঠিক কোড দিন। আগে কোড দিয়ে থাকলে অথবা নিবন্ধনের ৩০ দিন পার হলে নতুন কোড দেওয়া যাবে না।'); }
    finally { setBusy(false); }
  };
  const n = (s: string) => /^\d{1,9}$/.test(s) ? Number(s) : 0;
  const directBps = data?.direct_bps ?? 500;
  const indirectBps = data?.indirect_bps ?? 100;
  const first = Math.floor(n(direct) * n(net) * 100 * directBps / 10000);
  const second = Math.floor(n(indirect) * n(net) * 100 * indirectBps / 10000);
  return <Screen title="রেফারেল ও আয়" onRefresh={() => void load()} refreshing={loading}>
    {error ? <Banner text={error} /> : null}
    {!data ? <Button label="আবার চেষ্টা করুন" busy={loading} onPress={() => void load()} /> : <>
      <Card dark><H2 light>পরিচিতদের আমন্ত্রণ জানান</H2><P light>গেস্ট ও শ্রোতা আমন্ত্রণের মাধ্যমে যোগ্য পেইড সেশন থেকে অতিরিক্ত আয়ের সুযোগ।</P>
        <P light>{data.enabled ? 'রেফারেল চালু আছে' : 'রেফারেল এখন বন্ধ আছে'}</P>
        <P light small>প্রত্যক্ষ {count(directBps / 100)}% · পরোক্ষ {count(indirectBps / 100)}% · মেয়াদ আজীবন</P>
      </Card>
      <ChipRow><Chip label="আমার আয়" active={tab === 'overview'} onPress={() => setTab('overview')} /><Chip label="আমার ট্রি" active={tab === 'tree'} onPress={() => setTab('tree')} /><Chip label="আয়ের উদাহরণ" active={tab === 'example'} onPress={() => setTab('example')} /><Chip label="ইতিহাস" active={tab === 'history'} onPress={() => setTab('history')} /></ChipRow>
      {!data.indirect_enabled ? <Banner tone="info" text="পরোক্ষ কমিশন এখন বন্ধ। অ্যাডমিন চালু করলে প্রযোজ্য হবে।" /> : null}
      {tab === 'overview' ? <>
        <Card><H2>আমার রেফারেল আয়</H2><Row left="যাচাইয়ের অপেক্ষায়" right={taka(data.held_paisa)} /><Row left="ওয়ালেটে যোগ হয়েছে" right={taka(data.released_paisa)} /><P soft small>ওয়ালেটে যোগ হওয়া কমিশন মূল ব্যালেন্সে দেখা যাবে।</P></Card>
        <Card>
          <H2>আমার আমন্ত্রণ</H2>
          {data.code ? <Row left="আমার কোড" right={data.code} /> : null}
          <Button label="গেস্ট আমন্ত্রণ করুন" disabled={!data.enabled || !data.code} onPress={() => showInvite('a')} />
          <Button label="শ্রোতা আমন্ত্রণ করুন" variant="outline" disabled={!data.enabled || !data.code} onPress={() => showInvite('b')} />
          {inviteUrl ? <>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <TextInput
                key={inviteUrl}
                ref={linkInput}
                accessibilityLabel="রেফারেল লিংক"
                value={inviteUrl}
                selectTextOnFocus
                showSoftInputOnFocus={false}
                style={{ flex: 1, color: colors.brand, paddingVertical: 10 }}
              />
              <Pressable accessibilityRole="button" accessibilityLabel="কপির জন্য লিংক সিলেক্ট করুন"
                onPress={() => linkInput.current?.focus()}
                style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
                <P bold>⧉</P>
              </Pressable>
            </View>
            <P small soft>আইকনে চাপ দিয়ে লিংক সিলেক্ট করুন, তারপর Copy চাপুন।</P>
          </> : null}
        </Card>
        <Card><H2>কে আপনাকে আমন্ত্রণ জানিয়েছেন?</H2>{data.parent ? <P>{data.parent}</P> : <><Field label="রেফারেল কোড" value={code} onChangeText={setCode} maxLength={32} autoCapitalize="characters" /><Button label="কোড যোগ করুন" busy={busy} disabled={!data.enabled || !code.trim()} onPress={() => void claim()} /></>}</Card>
      </> : null}
      {tab === 'tree' ? <Card><H2>{profile.nickname || 'আমি'}</H2><P soft small>আপনার সম্পূর্ণ রেফারেল ট্রি। প্রথম দুই স্তরে কমিশন প্রযোজ্য।</P>{data.members.length === 0 ? <P soft>এখনো কোনো সদস্য যুক্ত হননি।</P> : data.members.map(m => <View key={m.id} style={{ gap: 4, marginLeft: Math.min(m.level-1,4)*12, paddingLeft: 12, borderLeftWidth: 2, borderColor: colors.brand }}><P bold>{m.nickname} · {m.role === 'a' ? 'গেস্ট' : 'শ্রোতা'}</P><P soft small>স্তর {count(m.level)} · {m.level === 1 ? 'প্রত্যক্ষ কমিশন' : m.level === 2 ? 'পরোক্ষ কমিশন' : 'কমিশনের দুই স্তরের বাইরে'} · আজীবন রেফারেল</P></View>)}</Card> : null}
      {tab === 'example' ? <>
        <Card><H2>উদাহরণ দিয়ে বুঝুন</H2><P bold>মায়া → রিমা → আলী</P><P>আলীর যোগ্য পেইড সেশন থেকে প্ল্যাটফর্মের কমিশনযোগ্য নিট আয় ১,০০০৳ হলে রিমার প্রত্যক্ষ কমিশন ৫০৳ এবং মায়ার পরোক্ষ কমিশন ১০৳ হবে। এটি প্রস্তাবিত ৫% ও ১% হারের উদাহরণ।</P><P soft small>পরোক্ষ কমিশন চালু থাকলেই সেটি প্রযোজ্য। তৃতীয় স্তর থেকে কমিশন নেই।</P></Card>
        <Card><H2>সম্ভাব্য মাসিক আয়ের হিসাব</H2><Field label="সরাসরি সদস্য সংখ্যা" value={direct} onChangeText={setDirect} keyboardType="number-pad" maxLength={9} /><Field label="পরোক্ষ সদস্য সংখ্যা" value={indirect} onChangeText={setIndirect} keyboardType="number-pad" maxLength={9} /><Field label="প্রতি সদস্যের কমিশনযোগ্য মাসিক নিট আয় (৳)" value={net} onChangeText={setNet} keyboardType="number-pad" maxLength={9} /><Row left="প্রত্যক্ষ কমিশনের উদাহরণ" right={taka(first)} /><Row left="পরোক্ষ কমিশনের উদাহরণ" right={taka(second)} /><Row left="দুই হার চালু থাকলে মোট" right={taka(first + second)} /><Banner tone="info" text="এটি সম্ভাব্য আয়ের উদাহরণ। প্রকৃত আয় নির্ভর করবে যোগ্য পেইড সেশন ও চালু কমিশনের ওপর। উদাহরণের টাকা ব্যালেন্সে যোগ হয় না।" /></Card>
      </> : null}
      {tab === 'history' ? <Card><H2>কমিশনের ইতিহাস</H2>{data.entries.length === 0 ? <P soft>এখনো কমিশন জমা হয়নি।</P> : data.entries.map(e => <Row key={e.id} left={status[e.status] ?? 'যাচাই চলছে'} right={taka(e.amount_paisa)} sub={`${date(e.created_at)} · ${e.level === 1 ? 'প্রত্যক্ষ' : 'পরোক্ষ'}`} />)}<P soft small>সর্বশেষ ১০০টি হিসাব দেখানো হয়।</P></Card> : null}
      <Card><H2>কীভাবে কমিশন হয়?</H2><P small>নিবন্ধন ও আমন্ত্রণ সম্পূর্ণ ফ্রি। যোগ্য পেইড সেশন শেষে শ্রোতার পারিশ্রমিক, ফেরত ও সরাসরি খরচ বাদ দিয়ে প্ল্যাটফর্মের নিট অংশ থেকে কমিশন হিসাব হয়। ফ্রি, নিজের সঙ্গে করা বা বাতিল সেশনে কমিশন হয় না।</P><P small>দুই পক্ষেরই রেফারেল থাকলে একই নিট আয়ের ওপর প্রত্যেক পক্ষের প্রত্যক্ষ ও পরোক্ষ কমিশন আলাদাভাবে হিসাব হয়। ৫% ও ১% হারে দুই পক্ষ মিলিয়ে সর্বোচ্চ ১২%।</P></Card>
    </>}
  </Screen>;
}
