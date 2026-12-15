import { ListState } from '../ListState';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  BOOKING_RULES, dhakaDay, dhakaTimeToMs, sessionPhase, slotStatus,
  type AvailabilitySlot, type Booking, type BookingRate, type SlotMode,
} from '@opurnota/shared-core';
import { useSignedIn } from '../auth';
import { count, taka } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import { Banner, Button, Card, Chip, ChipRow, H2, P, Row, Screen } from '../ui';
import { ClockField } from './ClockPicker';
import { getBookingAdapter } from './adapter';
import { DemoBanner, at, bookingStatusLabel, clock, countdown, mediaLabel, modeLabel, nextDays, slotStatusLabel, useNow } from './common';

type Form = { id?: string; date: string; start: string; end: string; max: string; mode: SlotMode };

const hhmm = (ms: number) => new Date(ms + 6 * 3_600_000).toISOString().slice(11, 16);

/** Listener: publish free-time slots and see bookings with a countdown. */
export function ListenerSlotsScreen() {
  const { profile } = useSignedIn();
  const nav = useNav();
  const adapter = getBookingAdapter();
  const now = useNow();
  const [view, setView] = useState<'slots' | 'bookings'>('slots');
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [rates, setRates] = useState<BookingRate[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const load = useCallback(async () => {
    try {
    const [s, b, r] = await Promise.all([adapter.listSlots(profile.id), adapter.listBookings({ listenerId: profile.id }), adapter.getRates()]);
    setSlots(s.sort((x, y) => x.startsAt - y.startsAt)); setBookings(b); setRates(r);
      setLoadError(false);
    } catch { setLoadError(true); }
    finally { setLoading(false); }
  }, [adapter, profile.id]);
  useEffect(() => { void load(); }, [load]);

  const days = useMemo(() => nextDays(14), []);
  const startNew = () => { setError(''); setNotice(''); setForm({ date: days[0]![0], start: '', end: '', max: '30', mode: 'audio' }); };
  const startEdit = (s: AvailabilitySlot) => {
    setError(''); setNotice('');
    setForm({ id: s.id, date: dhakaDay(s.startsAt), start: hhmm(s.startsAt), end: hhmm(s.endsAt), max: String(s.maxDurationMinutes), mode: s.mode });
  };

  const save = async () => {
    if (!form) return;
    const startsAt = dhakaTimeToMs(form.date, form.start);
    let endsAt = dhakaTimeToMs(form.date, form.end);
    if (startsAt === null || endsAt === null) { setError('শুরু ও শেষের সময় ঘড়ি থেকে বেছে নিন।'); return; }
    if (endsAt <= startsAt) endsAt += 86_400_000; // ends after midnight
    setBusy(true); setError('');
    try {
      await adapter.saveSlot(profile.id, { startsAt, endsAt, maxDurationMinutes: Number(form.max), mode: form.mode }, form.id);
      setForm(null); setNotice(form.id ? 'স্লট আপডেট হয়েছে।' : 'স্লট প্রকাশ হয়েছে।'); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'স্লট সেভ করা যায়নি।'); }
    setBusy(false);
  };

  const remove = async (id: string) => {
    setError(''); setNotice('');
    try { await adapter.removeSlot(profile.id, id); setNotice('স্লট মুছে ফেলা হয়েছে।'); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'মুছে ফেলা যায়নি।'); }
  };

  const upcoming = bookings.filter((b) => b.status === 'confirmed' || b.status === 'active');
  const past = bookings.filter((b) => !(b.status === 'confirmed' || b.status === 'active')).reverse();

  if (loading || loadError) return <Screen title="সেশন বুকিং" onBack={() => nav.back()}>
    <ListState state={loading ? 'loading' : 'error'} title={loading ? 'বুকিং লোড হচ্ছে…' : 'বুকিং লোড করা যায়নি'} onRetry={() => { setLoading(true); void load(); }} />
  </Screen>;

  return (
    <Screen title="বুকিং স্লট" subtitle="আপনার ফ্রি সময় প্রকাশ করুন">
      <DemoBanner />
      <Card>
        <H2>বুকিং সেশনের রেট</H2>
        <P soft small>রেট অ্যাডমিন ঠিক করেন। আপনি পাবেন আসল সংযুক্ত সময় অনুযায়ী।</P>
        {rates.map((r) => <Row key={r.media} left={mediaLabel[r.media]} sub={`অতিথি দেন ${taka(r.customerPaisa)}/মিনিট`} right={`${taka(r.listenerPaisa)}/মিনিট`} />)}
      </Card>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip label="আমার স্লট" active={view === 'slots'} onPress={() => setView('slots')} />
        <Chip label={`বুকিং (${count(upcoming.length)})`} active={view === 'bookings'} onPress={() => setView('bookings')} />
      </View>
      {error ? <Banner text={error} /> : null}
      {notice ? <Banner tone="success" text={notice} /> : null}

      {view === 'slots' && (form ? (
        <Card>
          <H2>{form.id ? 'স্লট বদলান' : 'নতুন স্লট'}</H2>
          <P bold>তারিখ</P>
          <ChipRow scroll gap={8}>
            {days.map(([d, label]) => <Chip key={d} label={label} active={form.date === d} onPress={() => setForm({ ...form, date: d })} />)}
          </ChipRow>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><ClockField label="শুরু" value={form.start} onChange={(v) => setForm({ ...form, start: v })} /></View>
            <View style={{ flex: 1 }}><ClockField label="শেষ" value={form.end} onChange={(v) => setForm({ ...form, end: v })} /></View>
          </View>
          <P bold>একটি বুকিংয়ে সর্বোচ্চ সময়</P>
          <ChipRow gap={8}>
            {['10', '15', '20', '30', '45', '60', '90', '120'].map((m) => <Chip key={m} label={`${count(Number(m))} মিনিট`} active={form.max === m} onPress={() => setForm({ ...form, max: m })} />)}
          </ChipRow>
          <P bold>সেশনের ধরন</P>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(['audio', 'audio_video'] as SlotMode[]).map((m) => <Chip key={m} label={modeLabel[m]} active={form.mode === m} onPress={() => setForm({ ...form, mode: m })} />)}
          </View>
          <P soft small>{`কমপক্ষে ${count(BOOKING_RULES.minBookingMinutes)} মিনিট। দুই বুকিংয়ের মাঝে ১ মিনিট বিরতি অ্যাপ নিজেই রাখে।`}</P>
          <Button label={form.id ? 'আপডেট করুন' : 'স্লট প্রকাশ করুন'} onPress={() => void save()} busy={busy} />
          <Button label="বাতিল" variant="outline" onPress={() => setForm(null)} />
        </Card>
      ) : (
        <>
          <Button label="+ নতুন ফ্রি স্লট" onPress={startNew} />
          {slots.length === 0 && <Card><H2>এখনও কোনো স্লট নেই</H2><P soft>নতুন ফ্রি সময় প্রকাশ করতে উপরের বাটন চাপুন।</P></Card>}
          {slots.map((s) => {
            const inSlot = bookings.filter((b) => b.slotId === s.id);
            const status = slotStatus(s, inSlot, now);
            const editable = status === 'available' || status === 'booked';
            return (
              <Card key={s.id} style={{ borderLeftWidth: 4, borderLeftColor: colors.brand }}>
                <Row left={`${at(s.startsAt)} – ${clock(s.endsAt)}`} sub={`${modeLabel[s.mode]} · সর্বোচ্চ ${count(s.maxDurationMinutes)} মিনিট · বুকিং ${count(inSlot.filter((b) => b.status !== 'cancelled').length)}টি`} right={slotStatusLabel[status]} />
                {editable && (
                  <View style={{ flexDirection: 'row', gap: 16 }}>
                    <Pressable accessibilityRole="button" accessibilityLabel="বুকিং সময় বদলান" onPress={() => startEdit(s)} hitSlop={8}><Text style={{ color: colors.brandDark, fontWeight: '700' }}>বদলান</Text></Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel="বুকিং সময় মুছুন" onPress={() => void remove(s.id)} hitSlop={8}><Text style={{ color: colors.danger, fontWeight: '700' }}>মুছুন</Text></Pressable>
                  </View>
                )}
              </Card>
            );
          })}
        </>
      ))}

      {view === 'bookings' && (
        <>
          {upcoming.length === 0 && <Card><P soft>সামনে কোনো বুকিং নেই।</P></Card>}
          {upcoming.map((b) => {
            const phase = sessionPhase(b, now);
            return (
              <Card key={b.id} style={{ borderLeftWidth: 4, borderLeftColor: colors.brand }}>
                <Row left={`${at(b.startsAt)} – ${clock(b.endsAt)}`} sub={`${mediaLabel[b.media]} · ${count((b.endsAt - b.startsAt) / 60_000)} মিনিট`} right={bookingStatusLabel[b.status]} />
                <P bold>{phase === 'upcoming' || phase === 'joinable' ? `শুরু হতে বাকি ${countdown((b.startsAt - now) / 1000)}` : `শেষ হতে বাকি ${countdown((b.endsAt - now) / 1000)}`}</P>
                {phase !== 'upcoming' && <Button label="সেশনে যোগ দিন" onPress={() => nav.push({ name: 'booking-session', bookingId: b.id })} />}
              </Card>
            );
          })}
          {past.length > 0 && <H2>আগের বুকিং</H2>}
          {past.map((b) => <Row key={b.id} left={at(b.startsAt)} sub={mediaLabel[b.media]} right={bookingStatusLabel[b.status]} />)}
        </>
      )}
    </Screen>
  );
}

