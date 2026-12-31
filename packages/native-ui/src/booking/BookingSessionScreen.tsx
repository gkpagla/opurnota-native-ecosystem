import { View } from 'react-native';
import { RtcSurfaceView } from 'react-native-agora';
import { useCaptureProtection } from '../call/screen-protection';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BOOKING_RULES, connectedSecondsInWindow, extensionOffer, sessionPhase,
  type AvailabilitySlot, type Booking, type BookingSettlement, type SessionEndCause,
  sessionUserMessage,
} from '@opurnota/shared-core';
import { AgoraSession, ensureCallPermissions } from '../call/agora';
import { useSignedIn } from '../auth';
import { count, formatDuration, taka } from '../format';
import { useNav } from '../nav';
import { Banner, Button, Card, H2, P, Row, Screen } from '../ui';
import { getBookingAdapter, slotHolds } from './adapter';
import { VideoCallChat } from '../call/CallChat';
import { DemoBanner, at, clock, countdown, mediaLabel, useNow } from './common';

/**
 * A booked session from either side: countdown, 2-minute warning, extension offer and
 * automatic end at the booked end time. Real audio/video joins in step 9 (native calling);
 * until then the demo buttons stand in for both sides joining.
 *
 * With a server-backed adapter (heartbeat/tick present) the server is the clock and the judge:
 * join = first heartbeat, a heartbeat every 10 s, countdown uses server time, the other side counts
 * as joined once the server measures connected time, and the end/no-show settlement comes from tick.
 */
export function BookingSessionScreen({ bookingId }: { bookingId: string }) {
  const { profile, role, supabase, config } = useSignedIn();
  const nav = useNav();
  const adapter = getBookingAdapter();
  const deviceNow = useNow(500);
  const guest = role === 'a';
  const [booking, setBooking] = useState<Booking | null>(null);
  const [slot, setSlot] = useState<AvailabilitySlot | null>(null);
  const [others, setOthers] = useState<Booking[]>([]);
  const [balance, setBalance] = useState(0);
  const [joined, setJoined] = useState<{ me: number | null; other: number | null }>({ me: null, other: null });
  const [result, setResult] = useState<BookingSettlement | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const finishing = useRef(false);
  const rtc = useRef<AgoraSession | null>(null);
  const rtcConnected = useRef(false);
  const rtcAudio = useRef(false);
  const rtcVideo = useRef(false);
  const [remoteUid, setRemoteUid] = useState<number | null>(null);
  const [remoteVideo, setRemoteVideo] = useState(false);
  const captureReady = useCaptureProtection('call', remoteUid !== null && !result);
  const starting = useRef(false);
  const disposed = useRef(false);
  useEffect(() => {
    disposed.current = false;
    return () => { disposed.current = true; rtc.current?.leave(); rtc.current = null; };
  }, []);
  useEffect(() => {
    if (result) { rtc.current?.leave(); rtc.current = null; }
  }, [result]);
  const server = Boolean(adapter.heartbeat && adapter.tick);
  const [offset, setOffset] = useState(0);
  const [serverConnected, setServerConnected] = useState(0);
  const now = deviceNow + offset;

  const load = useCallback(async () => {
    const mine = await adapter.listBookings(guest ? { guestId: profile.id } : { listenerId: profile.id });
    const b = mine.find((x) => x.id === bookingId) ?? null;
    setBooking(b);
    if (!b) return;
    const [slots, listenerBookings, bal] = await Promise.all([adapter.listSlots(b.listenerId), adapter.listBookings({ listenerId: b.listenerId }), adapter.getBalance(profile.id)]);
    setSlot(slots.find((s) => s.id === b.slotId) ?? null); setOthers(slotHolds(adapter, b.slotId, listenerBookings)); setBalance(bal);
  }, [adapter, bookingId, guest, profile.id]);
  useEffect(() => { void load(); }, [load]);

  const finish = useCallback(async (cause: SessionEndCause, endedAt: number | null) => {
    if (!booking || finishing.current) return;
    finishing.current = true;
    const both = joined.me !== null && joined.other !== null ? Math.max(joined.me, joined.other) : null;
    const connected = both === null ? 0 : connectedSecondsInWindow(booking, [{ from: both, to: endedAt ?? booking.endsAt }]);
    try { setResult(await adapter.finish(booking.id, { endedAt, cause, connectedSeconds: connected })); }
    catch (e) { setError(sessionUserMessage(e instanceof Error ? e.message : '', 'সেশন শেষ করা যায়নি।')); finishing.current = false; }
  }, [adapter, booking, joined]);

  // Server mode: heartbeat every 10 s after joining. The server measures connected time and may settle.
  useEffect(() => {
    if (!server || !booking || result || joined.me === null) return;
    let stop = false;
    const beat = async () => {
      if (!rtcConnected.current || !rtcAudio.current || (booking.media === 'video' && !rtcVideo.current)) return;
      try {
        const sent = Date.now();
        const h = await adapter.heartbeat!(booking.id);
        if (stop) return;
        setOffset(h.serverNow - Math.round((sent + Date.now()) / 2));
        setServerConnected(h.connectedSeconds);
        if (h.connectedSeconds > 0) setJoined((j) => ({ ...j, other: j.other ?? Date.now() }));
        if (h.settlement) setResult(h.settlement);
      } catch (e) { if (!stop) setError(sessionUserMessage(e instanceof Error ? e.message : '', 'সংযোগে সমস্যা হচ্ছে।')); }
    };
    const t = setInterval(() => void beat(), 10_000);
    return () => { stop = true; clearInterval(t); };
  }, [server, adapter, booking, result, joined.me]);

  // Disconnect exactly at the booked end, or settle a listener no-show after 5 minutes.
  // Server mode asks the server (tick) every 2 s once the time has come, until it settles.
  const lastTick = useRef(0);
  useEffect(() => {
    if (!booking || result) return;
    const due = now >= booking.endsAt || (server && now >= booking.startsAt + BOOKING_RULES.listenerNoShowSeconds * 1000 && serverConnected === 0);
    if (!due) return;
    if (!server) { if (now >= booking.endsAt) void finish('time_up_or_guest', null); return; }
    if (Date.now() - lastTick.current < 2000) return;
    lastTick.current = Date.now();
    void adapter.tick!(booking.id).then((s) => { if (s) setResult(s); }).catch(() => undefined);
  }, [now, booking, result, finish, server, adapter, serverConnected]);

  if (!booking) return <Screen title="সেশন" onBack={() => nav.back()}><Card><P soft>বুকিং পাওয়া যায়নি।</P></Card></Screen>;

  const phase = sessionPhase(booking, now);
  const listenerJoin = guest ? joined.other : joined.me;
  const listenerMissing = listenerJoin === null && now >= booking.startsAt + BOOKING_RULES.listenerNoShowSeconds * 1000;
  const offer = guest && slot && phase === 'ending_soon' ? extensionOffer(booking, { now, slot, listenerBookings: others, balancePaisa: balance }) : null;

  const join = async () => {
    setError('');
    const t = Date.now();
    if (server) {
      if (starting.current || rtc.current) return;
      starting.current = true;
      try {
        if (!await ensureCallPermissions(booking.media)) {
          throw new Error(booking.media === 'video' ? 'ক্যামেরা ও মাইক্রোফোনের অনুমতি দিন।' : 'মাইক্রোফোনের অনুমতি দিন।');
        }
        const fetchToken = async () => {
          const session = await supabase.auth.getSession();
          const request = (token: string) => fetch(`${config.apiBaseUrl}/api/agora`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ action: 'token', callId: booking.id }),
          });
          const access = session.data.session?.access_token;
          if (!access) throw new Error('আবার লগইন করুন।');
          let response = await request(access);
          if (response.status === 401 || response.status === 403) {
            const refresh = await supabase.auth.refreshSession();
            if (refresh.data.session) response = await request(refresh.data.session.access_token);
          }
          if (!response.ok) throw new Error('বুকিংয়ের অডিও সংযোগ পাওয়া যায়নি।');
          const data = await response.json();
          if (data.provider !== 'agora' || !data.token) throw new Error('অডিও সংযোগ প্রস্তুত নেই।');
          return data as { appId: string; token: string; uid: number };
        };
        const token = await fetchToken();
        if (disposed.current) return;
        rtc.current = new AgoraSession({ ...token, channel: booking.id, media: booking.media }, {
          onConnected: (connected) => {
            rtcConnected.current = connected;
            if (connected) void supabase.rpc('native_booking_attend', { p_booking: booking.id }).then(({ error }) => {
              if (!disposed.current && !error) setJoined(j => ({ ...j, me: j.me ?? Date.now() }));
              if (!disposed.current && error) {
                rtc.current?.leave(); rtc.current = null;
                setError('বুকিংয়ে যোগ দেওয়া যায়নি।');
              }
            });
          },
          onRemoteAudio: (live) => { rtcAudio.current = live; },
          onRemoteVideo: (live) => { rtcVideo.current = live; if (!disposed.current) setRemoteVideo(live); },
          onRemoteLeft: () => { rtcAudio.current = false; rtcVideo.current = false; if (!disposed.current) setRemoteVideo(false); },
          onTokenWillExpire: () => { void fetchToken().then(next => rtc.current?.renewToken(next.token)).catch(() => undefined); },
        });
        rtc.current.join();
        setRemoteUid(rtc.current.remoteUid);
      } catch (e) {
        rtc.current?.leave(); rtc.current = null;
        if (!disposed.current) setError(sessionUserMessage(e instanceof Error ? e.message : '', 'যোগ দেওয়া যায়নি।'));
      } finally { starting.current = false; }
      return;
    }
    try { await adapter.markJoined(booking.id, guest ? 'guest' : 'listener', t); }
    catch (e) { setError(sessionUserMessage(e instanceof Error ? e.message : '', 'যোগ দেওয়া যায়নি।')); return; }
    setJoined((j) => ({ ...j, me: j.me ?? t }));
  };
  const demoOtherJoins = async () => {
    const t = Date.now();
    await adapter.markJoined(booking.id, guest ? 'listener' : 'guest', t);
    setJoined((j) => ({ ...j, other: j.other ?? t }));
  };
  const extend = async () => {
    setError('');
    try { setBooking(await adapter.extend(profile.id, booking.id)); setNotice(`${count(BOOKING_RULES.extensionMinutes)} মিনিট বাড়ানো হয়েছে।`); await load(); }
    catch (e) { setError(sessionUserMessage(e instanceof Error ? e.message : '', 'সময় বাড়ানো যায়নি।')); }
  };

  if (result) {
    return (
      <Screen title="সেশন শেষ" onBack={() => nav.back()}>
        <Card>
          <H2>{result.outcome === 'listener_no_show' ? 'শ্রোতা আসেননি' : result.outcome === 'both_no_show' ? 'কেউ যোগ দেননি' : 'সেশনের হিসাব'}</H2>
          {guest ? (
            <>
              <Row left="কাটা হয়েছে" right={taka(result.guestChargePaisa)} />
              <Row left="ফেরত" right={taka(result.guestRefundPaisa)} />
              {result.listenerLateSeconds > 0 && <P small>{`শ্রোতা ${formatDuration(result.listenerLateSeconds)} দেরি করেছেন, সেই সময়ের টাকা ফেরত।`}</P>}
            </>
          ) : (
            <>
              <Row left="আয়" right={taka(result.listenerEarningPaisa)} />
              {result.listenerPenaltyPaisa > 0 && <Row left="জরিমানা (১০%)" right={taka(result.listenerPenaltyPaisa)} />}
              {result.listenerPenaltyPaisa > 0 && <P small>ব্যালেন্সে না থাকলে বাকি অংশ পরের আয় থেকে কাটা হবে। অ্যাডমিন রিভিউ করবেন।</P>}
            </>
          )}
        </Card>
        <Button label="ফিরে যান" onPress={() => nav.back()} />
      </Screen>
    );
  }

  return (
    <Screen title={mediaLabel[booking.media]} subtitle={`${at(booking.startsAt)} – ${clock(booking.endsAt)}`} onBack={() => nav.back()}>
      {!server && <DemoBanner />}
      {booking.media === 'video' && remoteUid !== null && captureReady ? (
        <View style={{ height: 300, backgroundColor: '#0B1926', borderRadius: 16, overflow: 'hidden' }}>
          {remoteVideo ? <RtcSurfaceView style={{ flex: 1 }} canvas={{ uid: remoteUid }} />
            : <P light>অপর পক্ষের ভিডিওর অপেক্ষায়…</P>}
          <View style={{ position: 'absolute', right: 8, bottom: 8, width: 90, height: 120 }}>
            <RtcSurfaceView style={{ flex: 1 }} canvas={{ uid: 0 }} zOrderMediaOverlay />
          </View>
          {joined.me && joined.other ? <VideoCallChat callKey={`booking:${booking.id}`} myId={profile.id} /> : null}
        </View>
      ) : null}
      <Card dark>
        <P light bold>{phase === 'upcoming' || phase === 'joinable' ? 'শুরু হতে বাকি' : 'শেষ হতে বাকি'}</P>
        <H2 light>{countdown(((phase === 'upcoming' || phase === 'joinable' ? booking.startsAt : booking.endsAt) - now) / 1000)}</H2>
        <P light small>{joined.me ? 'আপনি যোগ দিয়েছেন' : 'আপনি এখনো যোগ দেননি'} · {joined.other ? (guest ? 'শ্রোতা যোগ দিয়েছেন' : 'অতিথি যোগ দিয়েছেন') : (guest ? 'শ্রোতার অপেক্ষা' : 'অতিথির অপেক্ষা')}</P>
      </Card>
      {phase === 'ending_soon' && <Banner tone="info" text="সেশন শেষ হতে ২ মিনিটের কম বাকি। সময় শেষ হলে নিজে থেকেই সংযোগ কেটে যাবে।" />}
      {notice ? <Banner tone="success" text={notice} /> : null}
      {error ? <Banner text={error} /> : null}
      {listenerMissing && (
        <Card>
          <P bold>{guest ? (joined.me ? 'শ্রোতা ৫ মিনিটেও আসেননি। পুরো টাকা ফেরত পাবেন।' : 'শ্রোতা ৫ মিনিটেও আসেননি। আপনি যোগ না দিলে টাকা ফেরত হবে না।') : 'আপনি ৫ মিনিটের মধ্যে যোগ দেননি। এটি নো-শো হিসেবে গণ্য হবে।'}</P>
          <Button label="সেশন বন্ধ করুন" onPress={() => void finish('time_up_or_guest', Date.now())} />
        </Card>
      )}
      {offer?.ok && (
        <Card>
          <P bold>{`আরও ${count(BOOKING_RULES.extensionMinutes)} মিনিট চান? শ্রোতার পরের সময় খালি আছে।`}</P>
          <Button label={`${taka(offer.pricePaisa)} দিয়ে সময় বাড়ান`} onPress={() => void extend()} />
        </Card>
      )}
      {(server ? now >= booking.startsAt && now < booking.endsAt : phase !== 'upcoming') && !joined.me && !listenerMissing && <Button label="সেশনে যোগ দিন" onPress={() => void join()} />}
      {phase === 'upcoming' && <P soft small>{`শুরুর ${count(BOOKING_RULES.joinEarlySeconds / 60)} মিনিট আগে থেকে যোগ দেওয়া যাবে।`}</P>}
      {server && <P soft small>কথা বলতে বুকিংয়ের সময় দুজনেই সেশনে যোগ দিন।</P>}
      {!server && phase !== 'upcoming' && !joined.other && <Button variant="outline" label={guest ? 'ডেমো: শ্রোতা যোগ দিলেন' : 'ডেমো: অতিথি যোগ দিলেন'} onPress={() => void demoOtherJoins()} />}
      {joined.me && (phase === 'live' || phase === 'ending_soon') && (
        <Button variant="outline" label="সেশন ছেড়ে দিন" onPress={() => void finish(guest ? 'time_up_or_guest' : 'listener_or_system', Date.now())} />
      )}
      {guest && joined.me && <P soft small>আগে ছেড়ে দিলে বাকি সময়ের টাকা ফেরত হয় না।</P>}
    </Screen>
  );
}
