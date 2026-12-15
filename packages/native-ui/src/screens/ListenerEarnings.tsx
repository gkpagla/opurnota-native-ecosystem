import { Text, View } from 'react-native';
import { connectedSeconds, count, formatDateTime, taka } from '../format';
import { colors } from '../theme';
import { Card, H2, P, Row } from '../ui';

type Earning = { id: number; paisa: number; created_at: string; source: string };
type Session = { media: string; media_at: string | null; stop_at: string | null; closed_at: string | null };

export function ListenerEarnings({ earnings, sessions, error }: {
  earnings: Earning[] | null; sessions: Record<string, Session>; error: boolean;
}) {
  // Display only. Group the already-loaded ledger entries by Bangladesh date.
  const days = new Map<string, number>();
  const dayKey = (date: Date) => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
  const now = new Date();
  const dates = Array.from({ length: 7 }, (_, i) => new Date(now.getTime() - (6 - i) * 86400000));
  for (const entry of earnings ?? []) {
    const key = dayKey(new Date(entry.created_at));
    days.set(key, (days.get(key) ?? 0) + Number(entry.paisa));
  }
  const values = dates.map(d => days.get(dayKey(d)) ?? 0);
  const max = Math.max(1, ...values);
  return <>
    <Card>
      <H2>আয়</H2>
      <P soft small>লোড করা সর্বশেষ ৩০টি আয়ের এন্ট্রি থেকে গত ৭ দিনের চিত্র</P>
      {earnings && earnings.length > 0 && <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 5, height: 110 }}>
        {dates.map((d, i) => <View key={i} accessible accessibilityLabel={formatDateTime(d.toISOString()) + ' ' + taka(values[i] ?? 0)}
          style={{ flex: 1, alignItems: 'center', gap: 4 }}>
          <Text style={{ color: colors.textSoft, fontSize: 10 }} numberOfLines={1}>{taka(values[i] ?? 0)}</Text>
          <View style={{ width: '72%', height: Math.max(3, 58 * (values[i] ?? 0) / max), backgroundColor: colors.brand, borderRadius: 5 }} />
          <Text style={{ color: colors.textSoft, fontSize: 10 }}>{new Intl.DateTimeFormat('bn-BD', { timeZone: 'Asia/Dhaka', day: 'numeric' }).format(d)}</Text>
        </View>)}
      </View>}
      {!error && earnings === null && <P soft>আয় লোড হচ্ছে…</P>}
      {earnings?.length === 0 && <P soft>এখনও কোনো সেশন আয় নেই।</P>}
    </Card>
    <Card>
      <H2>সেশন ইতিহাস</H2>
      {error && <P soft>আয়ের সব তথ্য লোড করা যায়নি। নিচে টেনে আবার চেষ্টা করুন।</P>}
      {earnings?.map(e => {
        const session = sessions[e.source];
        const seconds = connectedSeconds(session);
        return <Row key={e.id} left={session?.media === 'video' ? 'ভিডিও সেশন' : session?.media === 'audio' ? 'অডিও সেশন' : 'সেশন আয়'}
          sub={formatDateTime(e.created_at) + ' · ' + (seconds === null ? 'সময় পাওয়া যায়নি' : count(seconds) + ' সেকেন্ড')}
          right={taka(Number(e.paisa))} />;
      })}
    </Card>
  </>;
}
