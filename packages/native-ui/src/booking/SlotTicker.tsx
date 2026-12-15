import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, Text, View, type LayoutChangeEvent } from 'react-native';
import { freeWindows, type AvailabilitySlot, type Booking } from '@opurnota/shared-core';
import { colors } from '../theme';
import { useNav } from '../nav';
import { getBookingAdapter, slotHolds } from './adapter';
import { clock, useNow } from './common';
import { setBookingFocus } from './focus';

interface Item { key: string; listenerId: string; slotId: string; name: string; startsAt: number; media: string }

/**
 * "চলমান · কে কখন ফ্রি": a TV-headline style strip. Free slots scroll right to left for ever; holding a finger
 * on it pauses it, tapping a name or time opens that listener's booking page with the slot picked.
 */
export function SlotTicker() {
  const nav = useNav();
  const now = useNow(30000);
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [day, setDay] = useState<0 | 1>(0);
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    const a = getBookingAdapter(); let alive = true;
    void Promise.all([a.listSlots(), a.listBookings({}), a.listListeners()]).then(([s, b, l]) => {
      if (!alive) return; setSlots(s); setBookings(b); setNames(Object.fromEntries(l.map((x) => [x.id, x.nickname])));
    }).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  const items = useMemo<Item[]>(() => {
    const a = getBookingAdapter();
    const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
    const from = dayStart.getTime() + day * 86_400_000, to = from + 86_400_000;
    return slots.filter((s) => !s.cancelled && s.endsAt > now && s.startsAt < to && s.endsAt > from)
      .map((s) => ({ s, free: freeWindows(s, slotHolds(a, s.id, bookings), now) }))
      .filter((x) => x.free.length > 0)
      .sort((x, y) => x.free[0]!.startsAt - y.free[0]!.startsAt).slice(0, 12)
      .map(({ s, free }) => ({ key: s.id, listenerId: s.listenerId, slotId: s.id, name: names[s.listenerId] ?? 'শ্রোতা', startsAt: free[0]!.startsAt, media: s.mode === 'audio' ? 'অডিও' : 'অডিও+ভিডিও' }));
  }, [slots, bookings, names, now, day]);

  const x = useRef(new Animated.Value(0)).current;
  const [width, setWidth] = useState(0);
  const loop = useRef<Animated.CompositeAnimation | null>(null);
  const start = () => { if (width <= 0) return; x.setValue(0); loop.current = Animated.loop(Animated.timing(x, { toValue: -width, duration: Math.max(8000, width * 28), easing: Easing.linear, useNativeDriver: true })); loop.current.start(); };
  useEffect(() => { start(); return () => loop.current?.stop(); }, [width, items.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));

  const open = (i: Item) => { setBookingFocus({ listenerId: i.listenerId, slotId: i.slotId }); nav.setTab('booking'); };
  const tone = (i: Item) => (i.key.charCodeAt(i.key.length - 1) % 2 === 0
    ? { bg: 'rgba(244,147,122,0.12)', line: 'rgba(244,147,122,0.4)', fg: colors.coral, chip: colors.coral }
    : { bg: 'rgba(45,212,191,0.12)', line: 'rgba(45,212,191,0.4)', fg: colors.brandDark, chip: colors.mint });
  const row = (suffix: string) => items.map((i) => (
    <Pressable key={i.key + suffix} accessibilityRole="button" accessibilityLabel={`${i.name} ${clock(i.startsAt)} বুক করুন`} onPress={() => open(i)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 14, backgroundColor: tone(i).bg, borderWidth: 1, borderColor: tone(i).line, paddingHorizontal: 12, paddingVertical: 6, marginRight: 10 }}>
      <Text style={{ color: tone(i).fg, fontWeight: '800', fontSize: 13 }}>{i.name}</Text>
      <Text style={{ color: colors.textSoft, fontSize: 11.5 }}>{i.media}</Text>
      <Text style={{ color: '#0B1926', backgroundColor: tone(i).chip, fontWeight: '800', fontSize: 11, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, overflow: 'hidden' }}>{clock(i.startsAt)}</Text>
    </Pressable>));

  return (
    <View style={{ borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 10, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ color: colors.gold, fontWeight: '800', fontSize: 15 }}>✦ চলমান • কে কখন ফ্রি</Text>
        <View style={{ flexDirection: 'row', borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.deep, padding: 2 }}>
          {(['আজ', 'কাল'] as const).map((l, i) => (
            <Pressable key={l} accessibilityRole="button" onPress={() => setDay(i as 0 | 1)} style={{ borderRadius: 10, paddingHorizontal: 12, paddingVertical: 3, backgroundColor: day === i ? colors.mint : 'transparent' }}>
              <Text style={{ color: day === i ? '#0B1926' : colors.textSoft, fontWeight: '800', fontSize: 12 }}>{l}</Text>
            </Pressable>))}
        </View>
      </View>
      {items.length === 0
        ? <Text style={{ color: colors.textSoft, fontSize: 12.5 }}>এই দিনে কোনো খালি স্লট নেই।</Text>
        : (
          <View style={{ overflow: 'hidden' }} onTouchStart={() => loop.current?.stop()} onTouchEnd={start} onTouchCancel={start}>
            <Animated.View style={{ flexDirection: 'row', transform: [{ translateX: x }] }}>
              <View onLayout={onLayout} style={{ flexDirection: 'row' }}>{row('a')}</View>
              <View style={{ flexDirection: 'row' }}>{row('b')}</View>
            </Animated.View>
          </View>)}
    </View>
  );
}
