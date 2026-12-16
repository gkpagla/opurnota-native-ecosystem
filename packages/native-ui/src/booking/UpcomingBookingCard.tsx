import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import type { Booking } from '@opurnota/shared-core';
import { useSignedIn } from '../auth';
import { useNav } from '../nav';
import { Button, Card, H2, P } from '../ui';
import { getBookingAdapter } from './adapter';
import { at, clock, mediaLabel, useNow } from './common';

export function UpcomingBookingCard() {
  const { profile, role } = useSignedIn();
  const nav = useNav();
  const now = useNow(15_000);
  const [bookings, setBookings] = useState<Booking[]>([]);

  useEffect(() => {
    let mounted = true;
    let request = 0;
    const refresh = async () => {
      const attempt = ++request;
      try {
        const records = await getBookingAdapter().listBookings(role === 'a'
          ? { guestId: profile.id }
          : { listenerId: profile.id });
        if (mounted && attempt === request) setBookings(records);
      } catch {
        // Keep the last successful list while the network is unavailable.
      }
    };
    void refresh();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    const timer = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 30_000);
    return () => { mounted = false; sub.remove(); clearInterval(timer); };
  }, [profile.id, role]);

  const next = bookings.filter(booking =>
    (role === 'a' ? booking.guestId === profile.id : booking.listenerId === profile.id)
    && (booking.status === 'confirmed' || booking.status === 'active') && booking.endsAt > now,
  ).sort((a, b) => a.startsAt - b.startsAt)[0];
  if (!next) return null;

  return (
    <Card>
      <H2>পরের বুকিং</H2>
      <P>{mediaLabel[next.media]} · {at(next.startsAt)} – {clock(next.endsAt)}</P>
      <Button label={now >= next.startsAt ? 'সেশন খুলুন' : 'বুকিং দেখুন'}
        onPress={() => {
          if (now >= next.startsAt) nav.push({ name: 'booking-session', bookingId: next.id });
          else nav.setTab('booking');
        }} />
    </Card>
  );
}
