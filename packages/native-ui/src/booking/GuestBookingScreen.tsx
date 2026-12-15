import { colors } from '../theme';
import { ListState } from '../ListState';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import {
  BOOKING_RULES, bookingPricePaisa, dueReminder, freeWindows, modeAllows, sessionPhase, slotMatches,
  type AvailabilitySlot, type Booking, type BookingRate, type SessionMedia, type SlotFilter,
} from '@opurnota/shared-core';
import { useSignedIn } from '../auth';
import { count, taka } from '../format';
import { useNav } from '../nav';
import { Banner, Button, Card, Chip, ChipRow, H2, P, Row, Screen } from '../ui';
import { getBookingAdapter, slotHolds } from './adapter';
import { takeBookingFocus } from './focus';
import { DemoBanner, at, bookingStatusLabel, clock, countdown, mediaLabel, modeLabel, nextDays, useNow } from './common';

const timeBands: [string, number, number][] = [['সকাল', 6, 12], ['দুপুর', 12, 17], ['সন্ধ্যা', 17, 21], ['রাত', 21, 24]];
const MINUTE = 60_000;

/** Guest: browse listener free-time slots, book, and follow upcoming bookings. */
export function GuestBookingScreen() {
  const { profile } = useSignedIn();
  const nav = useNav();
  const adapter = getBookingAdapter();
  const now = useNow();
  const [view, setView] = useState<'browse' | 'mine'>('browse');
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [mine, setMine] = useState<Booking[]>([]);
  const [rates, setRates] = useState<BookingRate[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [balance, setBalance] = useState(0);
  const [filter, setFilter] = useState<SlotFilter>({});
  const [picked, setPicked] = useState<AvailabilitySlot | null>(null);
  const [shownReminders, setShownReminders] = useState<Record<string, number[]>>({});
  // Opened from the home slot ticker: show this listener's slots, with the tapped slot already picked.
  const focus = useRef(takeBookingFocus());
  const [onlyListener, setOnlyListener] = useState<string | null>(focus.current?.listenerId ?? null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const load = useCallback(async () => {
    try {
    const [s, all, my, r, l, bal] = await Promise.all([
      adapter.listSlots(), adapter.listBookings({}), adapter.listBookings({ guestId: profile.id }), adapter.getRates(), adapter.listListeners(), adapter.getBalance(profile.id),
    ]);
    setSlots(s); setBookings(all); setMine(my); setRates(r); setBalance(bal);
    setNames(Object.fromEntries(l.map((x) => [x.id, x.nickname])));
      setLoadError(false);
    } catch { setLoadError(true); }
    finally { setLoading(false); }
  }, [adapter, profile.id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const f = focus.current; if (!f?.slotId) return;
    const slot = slots.find((x) => x.id === f.slotId);
    if (slot) { setPicked(slot); focus.current = null; }
  }, [slots]);

  const days = useMemo(() => nextDays(7), []);
  const shown = useMemo(() => slots.filter((s) => !s.cancelled && s.endsAt > now)
    .map((s) => ({ slot: s, free: freeWindows(s, slotHolds(adapter, s.id, bookings), now) }))
    .filter(({ slot, free }) => (!onlyListener || slot.listenerId === onlyListener) && slotMatches(slot, free, rates, filter))
    .sort((a, b) => a.free[0]!.startsAt - b.free[0]!.startsAt), [slots, bookings, rates, filter, now, onlyListener]);

  const upcoming = mine.filter((b) => b.status === 'confirmed' || b.status === 'active');
  const reminder = upcoming.map((b) => ({ b, due: dueReminder(b, now, shownReminders[b.id] ?? []) })).find((x) => x.due !== null);

  if (loading || loadError) return <Screen title="সেশন বুকিং" onBack={() => nav.back()}>
    <ListState state={loading ? 'loading' : 'error'} title={loading ? 'বুকিং লোড হচ্ছে…' : 'বুকিং লোড করা যায়নি'} onRetry={() => { setLoading(true); void load(); }} />
  </Screen>;

  if (picked) {
    return <BookForm slot={picked} name={names[picked.listenerId] ?? 'শ্রোতা'} rates={rates} balance={balance}
      bookings={bookings} onDone={(done) => { setPicked(null); void load(); if (done) setView('mine'); }} />;
  }

  return (
    <Screen title="সেশন বুকিং" subtitle="শ্রোতার ফ্রি সময় আগে থেকে বুক করুন" onRefresh={() => void load()}>
      <DemoBanner />
      {reminder && (
        <Card dark>
          <P light bold>{`মনে করিয়ে দিচ্ছি: ${count(Math.round(reminder.due! / 60))} মিনিটের মধ্যে আপনার সেশন শুরু হবে (${clock(reminder.b.startsAt)})।`}</P>
          <Button label="ঠিক আছে" variant="light" onPress={() => setShownReminders((m) => ({ ...m, [reminder.b.id]: [...(m[reminder.b.id] ?? []), reminder.due!] }))} />
        </Card>
      )}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip label="স্লট খুঁজুন" active={view === 'browse'} onPress={() => setView('browse')} />
        <Chip label={`আমার বুকিং (${count(upcoming.length)})`} active={view === 'mine'} onPress={() => setView('mine')} />
      </View>

      {view === 'browse' && (
        <>
          <Card>
            <P bold>তারিখ</P>
            <ChipRow scroll gap={8}>
              <Chip label="যেকোনো দিন" active={!filter.date} onPress={() => setFilter({ ...filter, date: undefined })} />
              {days.map(([d, label]) => <Chip key={d} label={label} active={filter.date === d} onPress={() => setFilter({ ...filter, date: d })} />)}
            </ChipRow>
            <P bold>সময়</P>
            <ChipRow scroll gap={8}>
              <Chip label="যেকোনো" active={filter.fromHour === undefined} onPress={() => setFilter({ ...filter, fromHour: undefined, toHour: undefined })} />
              {timeBands.map(([label, from, to]) => <Chip key={label} label={label} active={filter.fromHour === from} onPress={() => setFilter({ ...filter, fromHour: from, toHour: to })} />)}
            </ChipRow>
            <P bold>ধরন ও রেট</P>
            <ChipRow scroll gap={8}>
              <Chip label="সব" active={!filter.media} onPress={() => setFilter({ ...filter, media: undefined })} />
              {(['audio', 'video'] as SessionMedia[]).map((m) => <Chip key={m} label={mediaLabel[m]} active={filter.media === m} onPress={() => setFilter({ ...filter, media: m })} />)}
              {rates.map((r) => (
                <Chip key={r.media} label={`${taka(r.customerPaisa)}/মিনিট পর্যন্ত`} active={filter.maxRatePaisa === r.customerPaisa}
                  onPress={() => setFilter({ ...filter, maxRatePaisa: filter.maxRatePaisa === r.customerPaisa ? undefined : r.customerPaisa })} />
              ))}
            </ChipRow>
          </Card>
          {onlyListener && <Chip label={`শুধু ${names[onlyListener] ?? 'এই শ্রোতা'} · সব শ্রোতা দেখুন`} active onPress={() => setOnlyListener(null)} />}
          {shown.length === 0 && <Card><H2>খালি স্লট পাওয়া যায়নি</H2><P soft>অন্য তারিখ বা সেশনের ধরন বেছে দেখুন।</P></Card>}
          {shown.map(({ slot, free }) => (
            <Card key={slot.id} style={{ borderLeftWidth: 4, borderLeftColor: colors.brand }}>
              <H2>{names[slot.listenerId] ?? 'শ্রোতা'}</H2>
              <P soft small>{`${modeLabel[slot.mode]} · একবারে সর্বোচ্চ ${count(slot.maxDurationMinutes)} মিনিট`}</P>
              {free.slice(0, 3).map((w) => <P key={w.startsAt} small>{`খালি: ${at(w.startsAt)} – ${clock(w.endsAt)}`}</P>)}
              <P small>{rates.filter((r) => modeAllows(slot.mode, r.media)).map((r) => `${mediaLabel[r.media]} ${taka(r.customerPaisa)}/মিনিট`).join(' · ')}</P>
              <Button label="বুক করুন" onPress={() => setPicked(slot)} />
            </Card>
          ))}
        </>
      )}

      {view === 'mine' && (
        <>
          {upcoming.length === 0 && <Card><P soft>সামনে কোনো বুকিং নেই।</P></Card>}
          {upcoming.map((b) => {
            const phase = sessionPhase(b, now);
            return (
              <Card key={b.id} style={{ borderLeftWidth: 4, borderLeftColor: colors.brand }}>
                <H2>{names[b.listenerId] ?? 'শ্রোতা'}</H2>
                <Row left={`${at(b.startsAt)} – ${clock(b.endsAt)}`} sub={`${mediaLabel[b.media]} · রিজার্ভ ${taka(b.reservedPaisa)}`} right={bookingStatusLabel[b.status]} />
                <P bold>{phase === 'upcoming' || phase === 'joinable' ? `শুরু হতে বাকি ${countdown((b.startsAt - now) / 1000)}` : `শেষ হতে বাকি ${countdown((b.endsAt - now) / 1000)}`}</P>
                {phase === 'ending_soon' && <Banner tone="info" text="সেশন শেষ হতে ২ মিনিটের কম বাকি।" />}
                {phase !== 'upcoming' && <Button label="সেশনে যোগ দিন" onPress={() => nav.push({ name: 'booking-session', bookingId: b.id })} />}
              </Card>
            );
          })}
          {mine.filter((b) => !upcoming.includes(b)).reverse().map((b) => (
            <Row key={b.id} left={`${names[b.listenerId] ?? 'শ্রোতা'} · ${at(b.startsAt)}`} sub={mediaLabel[b.media]} right={bookingStatusLabel[b.status]} />
          ))}
        </>
      )}
    </Screen>
  );
}

function BookForm({ slot, name, rates, balance, bookings, onDone }: {
  slot: AvailabilitySlot; name: string; rates: BookingRate[]; balance: number; bookings: Booking[]; onDone: (booked: boolean) => void;
}) {
  const { profile } = useSignedIn();
  const adapter = getBookingAdapter();
  const now = useNow(30_000);
  const medias = (['audio', 'video'] as SessionMedia[]).filter((m) => modeAllows(slot.mode, m));
  const [media, setMedia] = useState<SessionMedia>('audio');
  const [minutes, setMinutes] = useState<number>(BOOKING_RULES.minBookingMinutes);
  const [start, setStart] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Booking | null>(null);

  const free = useMemo(() => freeWindows(slot, slotHolds(adapter, slot.id, bookings), now + MINUTE), [adapter, slot, bookings, now]);
  const starts = useMemo(() => free.flatMap((w) => {
    const out: number[] = [];
    for (let t = w.startsAt; t + minutes * MINUTE <= w.endsAt && out.length < 12; t += BOOKING_RULES.startStepMinutes * MINUTE) out.push(t);
    return out;
  }).slice(0, 24), [free, minutes]);
  const lengths = [10, 15, 20, 30, 45, 60, 90, 120].filter((m) => m <= slot.maxDurationMinutes);
  const rate = rates.find((r) => r.media === media);
  const price = rate ? bookingPricePaisa(minutes, rate.customerPaisa) : 0;

  const confirm = async () => {
    if (start === null) { setError('শুরুর সময় বেছে নিন।'); return; }
    setBusy(true); setError('');
    try { setDone(await adapter.book(profile.id, slot.id, { startsAt: start, minutes, media })); }
    catch (e) { setError(e instanceof Error ? e.message : 'বুক করা যায়নি।'); }
    setBusy(false);
  };

  if (done) {
    return (
      <Screen title="বুকিং নিশ্চিত" onBack={() => onDone(true)}>
        <Card dark>
          <H2 light>{`${name}-এর সাথে আপনার সেশন বুক হয়েছে`}</H2>
          <P light>{`${at(done.startsAt)} – ${clock(done.endsAt)}`}</P>
          <P light>{`${mediaLabel[done.media]} · ${taka(done.reservedPaisa)} রিজার্ভ করা হয়েছে`}</P>
        </Card>
        <Card>
          <P small>শ্রোতা ৫ মিনিটের মধ্যে না এলে পুরো টাকা ফেরত পাবেন। শ্রোতা দেরি করলে সেই সময়ের টাকা ফেরত পাবেন।</P>
          <P small>আপনি দেরিতে এলে, না এলে বা আগে চলে গেলে বাকি সময়ের টাকা ফেরত হয় না।</P>
          <P small>শুরুর ৩০ মিনিট ও ৫ মিনিট আগে অ্যাপে মনে করিয়ে দেওয়া হবে।</P>
        </Card>
        <Button label="আমার বুকিং দেখুন" onPress={() => onDone(true)} />
      </Screen>
    );
  }

  return (
    <Screen title="সেশন বুক করুন" subtitle={name} onBack={() => onDone(false)}>
      <DemoBanner />
      {medias.length > 1 && (
        <Card>
          <P bold>সেশনের ধরন</P>
          <View style={{ flexDirection: 'row', gap: 8 }}>{medias.map((m) => <Chip key={m} label={mediaLabel[m]} active={media === m} onPress={() => setMedia(m)} />)}</View>
        </Card>
      )}
      <Card>
        <P bold>কত মিনিট</P>
        <ChipRow gap={8}>
          {lengths.map((m) => <Chip key={m} label={`${count(m)} মিনিট`} active={minutes === m} onPress={() => { setMinutes(m); setStart(null); }} />)}
        </ChipRow>
        <P bold>শুরুর সময়</P>
        {starts.length === 0 ? <P soft small>এই দৈর্ঘ্যের জন্য খালি সময় নেই।</P> : (
          <ChipRow gap={8}>
            {starts.map((t) => <Chip key={t} label={at(t)} active={start === t} onPress={() => setStart(t)} />)}
          </ChipRow>
        )}
      </Card>
      <Card>
        <Row left="ফি" sub={rate ? `${taka(rate.customerPaisa)}/মিনিট × ${count(minutes)} মিনিট` : ''} right={taka(price)} />
        <Row left="ব্যালেন্স" right={taka(balance)} />
        <P soft small>বুক করার সময় পুরো ফি ব্যালেন্স থেকে রিজার্ভ হবে। সংযোগ হতে লাগা সময়ও বুক করা সময়ের মধ্যে ধরা হয়।</P>
      </Card>
      {error ? <Banner text={error} /> : null}
      <Button label={`${taka(price)} দিয়ে বুক করুন`} onPress={() => void confirm()} busy={busy} disabled={start === null || price > balance} />
      {price > balance && <Banner text="ব্যালেন্স যথেষ্ট নয়। আগে টাকা যোগ করুন।" />}
    </Screen>
  );
}
