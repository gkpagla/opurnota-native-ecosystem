import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { useSignedIn } from '../auth';
import { useNav } from '../nav';
import { colors } from '../theme';
import { taka, formatDateTime, sessionLabel } from '../format';
import { Button, Card, Loading, P, Screen } from '../ui';

export type MoneyCard = 'balance' | 'earned' | 'sms' | 'pending' | 'paid';
interface Summary { balance: number; earned: number; sms_cost: number; pending: number; paid: number }
const TITLES: Record<MoneyCard, string> = { balance: 'ব্যালেন্স', earned: 'মোট আয়', sms: 'এসএমএস খরচ', pending: 'উত্তোলন বাকি', paid: 'মোট উত্তোলন' };

/** Compact money card for a Listener's profile. One request when the page opens; each tile opens its own history page. */
export function ListenerMoneyCard() {
  const { supabase, profile, session } = useSignedIn();
  const nav = useNav();
  const [s, setS] = useState<Summary | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void supabase.rpc('listener_money_summary').then(({ data, error }) => { if (live) setS(error ? null : (data as Summary)); });
    return () => { live = false; };
  }, [supabase]);
  const open = (card: MoneyCard) => nav.push({ name: 'money-history', card });
  const tile = (card: MoneyCard, label: string, value: number | undefined, color: string, bg: string, icon = '') => (
    <Pressable key={card} accessibilityRole="button" accessibilityLabel={`${label} ইতিহাস`} onPress={() => open(card)}
      style={{ width: '48.5%', backgroundColor: bg, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 10 }}>
      <Text style={{ color: colors.textSoft, fontSize: 11 }}>{icon}{label}</Text>
      <Text style={{ color, fontSize: 15, fontWeight: '800', marginTop: 1 }}>{value === undefined ? '—' : taka(value)}</Text>
    </Pressable>
  );
  const phone = session?.user.phone ? `+${session.user.phone.replace(/^\+/, '')}` : '';
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          {profile.avatar_url ? <Image source={{ uri: profile.avatar_url }} style={{ width: 44, height: 44 }} />
            : <Text style={{ color: colors.white, fontSize: 20, fontWeight: '800' }}>{profile.nickname.charAt(0).toUpperCase() || '?'}</Text>}
        </View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: colors.text, fontSize: 15, fontWeight: '800' }}>{profile.nickname}</Text>
          <Text style={{ color: colors.textSoft, fontSize: 12 }}>শ্রোতা{phone ? ` • ${phone}` : ''}</Text>
        </View>
        <View style={{ backgroundColor: colors.tealSoft, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 3 }}>
          <Text style={{ color: colors.brandDark, fontSize: 11, fontWeight: '700' }}>সক্রিয়</Text>
        </View>
      </View>
      <Pressable accessibilityRole="button" onPress={() => open('balance')} style={{ marginTop: 10 }}>
        <Text style={{ color: colors.textSoft, fontSize: 12 }}>ব্যালেন্স</Text>
        <Text style={{ color: colors.text, fontSize: 28, fontWeight: '800' }}>{s ? taka(s.balance) : s === null ? '—' : '…'}</Text>
      </Pressable>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'space-between' }}>
        {tile('earned', 'মোট আয়', s?.earned, colors.text, colors.tealSoft)}
        {tile('sms', 'এসএমএস খরচ', s?.sms_cost, colors.red, colors.dangerBg)}
        {tile('pending', 'উত্তোলন বাকি', s?.pending, colors.amber, '#FEF3C7', '⏳ ')}
        {tile('paid', 'মোট উত্তোলন', s?.paid, colors.green, '#DCFCE7', '✓ ')}
      </View>
      {s === null ? <P small soft>হিসাব আনা যায়নি। পরে আবার খুলুন।</P> : null}
      <Text style={{ color: colors.textSoft, fontSize: 11 }}>
        যাচাই: {profile.is_verified ? 'হ্যাঁ' : 'না'} • যোগদান: {formatDateTime(profile.created_at).split(' · ')[0]}
      </Text>
    </Card>
  );
}

interface Row { at: string; paisa: number; label: string }

/** History page for one money card: loads only when opened, 30 rows at a time, newest first. */
export function MoneyHistoryScreen({ card }: { card: MoneyCard }) {
  const { supabase } = useSignedIn();
  const nav = useNav();
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(true);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async (before: string | null) => {
    setBusy(true); setFailed(false);
    const { data, error } = await supabase.rpc('listener_money_history', { p_card: card, p_before: before, p_limit: 30 });
    setBusy(false);
    if (error) { setFailed(true); return; }
    const got = (data ?? []) as Row[];
    setRows((r) => (before ? [...r, ...got] : got)); setMore(got.length === 30);
  }, [supabase, card]);
  useEffect(() => { void load(null); }, [load]);
  return (
    <Screen title={TITLES[card]} subtitle="ইতিহাস" onBack={() => nav.back()}>
      <Card>
        {rows.map((r, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: i < rows.length - 1 ? 1 : 0, borderBottomColor: colors.border }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: '600', fontSize: 13 }}>{sessionLabel(r.label) || TITLES[card]}</Text>
              <Text style={{ color: colors.textSoft, fontSize: 11 }}>{formatDateTime(r.at)}</Text>
            </View>
            <Text style={{ color: card === 'pending' ? colors.amber : card === 'paid' ? colors.green : r.paisa < 0 ? colors.red : colors.green, fontWeight: '800' }}>{card === 'pending' || card === 'paid' ? '' : r.paisa < 0 ? '−' : '+'}{taka(Math.abs(r.paisa))}</Text>
          </View>
        ))}
        {busy ? <Loading /> : null}
        {!busy && !failed && rows.length === 0 ? <P soft small>এখনো কিছু নেই।</P> : null}
        {failed ? <P small soft>ইতিহাস আনা যায়নি। আবার চেষ্টা করুন।</P> : null}
        {!busy && more ? <Button variant="outline" label="আরও দেখুন" onPress={() => void load(rows[rows.length - 1]?.at ?? null)} /> : null}
      </Card>
    </Screen>
  );
}
