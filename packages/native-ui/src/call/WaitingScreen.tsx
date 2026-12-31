import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Platform, Pressable, Text, View } from 'react-native';
import { useSignedIn } from '../auth';
import { count, dhakaToday } from '../format';
import { WAITING_LOOK, WAITING_LOOKS } from './waiting-look';

const DEFAULT_STATUS = 'প্রস্তুত শ্রোতাদের কাছে রিকোয়েস্ট পাঠানো হয়েছে…';
const BADGE = 108;

/**
 * Seconds of free time this call will start with, or null. Read ONCE when the screen opens (two small reads of the Guest's own rows, no timer):
 * today's free time left (daily_free_usage, the same rule cash_start_call uses) and whether this is a Friendly Session call (those never use it).
 * Anything unclear or failing shows no free mark at all.
 */
function useFreeSeconds(requestId: string | null): number | null {
  const { supabase, profile } = useSignedIn();
  const [free, setFree] = useState<number | null>(null);
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (!requestId || seen.current === requestId) return;
    seen.current = requestId;
    let alive = true;
    void Promise.all([
      supabase.from('daily_free_usage').select('used_seconds').eq('user_id', profile.id).eq('usage_date', dhakaToday()).maybeSingle(),
      supabase.from('cash_dispatches').select('fs_session_id').eq('id', requestId).maybeSingle(),
    ]).then(([usage, dispatch]) => {
      if (!alive) return;
      if (usage.error || dispatch.error) { setFree(null); return; }
      const used = Number((usage.data as { used_seconds?: number } | null)?.used_seconds ?? 0);
      const fs = (dispatch.data as { fs_session_id?: string | null } | null)?.fs_session_id;
      const left = Math.max(0, 60 - used);
      setFree(fs || left <= 0 ? null : left);
    }, () => undefined);
    return () => { alive = false; };
  }, [supabase, profile.id, requestId]);
  return free;
}

function Ring({ size, color, v }: { size: number; color: string; v: Animated.Value }) {
  return (
    <Animated.View pointerEvents="none" style={{
      position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: color,
      opacity: v.interpolate({ inputRange: [0, 1], outputRange: [1, 0.7] }),
      transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] }) }],
    }} />
  );
}

/**
 * The Guest's full-screen "looking for a Listener" and "connecting" screen (audio and video). It only draws; the request, the cancel and the call itself
 * stay in CallProvider. Web visitors, web Guests and the Guest app all see this one.
 */
export function WaitingScreen({ phase, media, status, requestId, topInset, bottomInset, onCancel }: {
  phase: 'waiting' | 'connecting'; media: 'audio' | 'video'; status: string; requestId: string | null;
  topInset: number; bottomInset: number; onCancel: () => void;
}) {
  const L = WAITING_LOOKS[WAITING_LOOK];
  const free = useFreeSeconds(requestId);
  const v0 = useRef(new Animated.Value(0)).current;
  const v1 = useRef(new Animated.Value(0)).current;
  const v2 = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const native = Platform.OS !== 'web';
    const loops = [v2, v1, v0].map((v) => Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: native }),
      Animated.timing(v, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: native }),
    ])));
    const timers = loops.map((l, i) => setTimeout(() => l.start(), i * 380));
    return () => { timers.forEach(clearTimeout); loops.forEach((l) => l.stop()); };
  }, [v0, v1, v2]);

  const connecting = phase === 'connecting';
  const inner = BADGE - 10;
  const S = inner * 1.5; // the logo is shown cropped to the heart, centred in the round badge
  const sub = connecting ? 'সেশন সংযুক্ত হচ্ছে… একটু অপেক্ষা করুন'
    : status && status !== DEFAULT_STATUS && !/প্রস্তুত হচ্ছে|পাঠানো হচ্ছে/.test(status) ? status : 'কেউ ধরলেই সেশন শুরু হবে। অনুগ্রহ করে এই পাতায় থাকুন।';
  const freeText = free === null ? '' : free >= 60 ? '১ মিনিট ফ্রি' : `ফ্রি ${count(free)} সেকেন্ড`;

  return (
    <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: L.bg, paddingTop: topInset + 8, paddingBottom: bottomInset + 20, paddingHorizontal: 24, zIndex: 50 }}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} accessibilityLiveRegion="polite">
        <View style={{ width: 260, height: 260, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ position: 'absolute', width: 300, height: 300, borderRadius: 150, backgroundColor: L.glow, opacity: 0.8 }} />
          <Ring size={250} color={L.rings[0]} v={v0} />
          <Ring size={190} color={L.rings[1]} v={v1} />
          <Ring size={142} color={L.rings[2]} v={v2} />
          {connecting ? <View style={{ position: 'absolute', width: 134, height: 134, borderRadius: 67, borderWidth: 5, borderColor: L.ringEdge }} /> : null}
          <View style={{ width: BADGE, height: BADGE }}>
            <View style={{ width: BADGE, height: BADGE, borderRadius: BADGE / 2, borderWidth: 5, borderColor: L.badgeBorder, backgroundColor: '#0B1926', overflow: 'hidden',
              shadowColor: '#0E8679', shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 8 }}>
              <Image source={require('../../assets/opurnota-logo.png')} accessibilityIgnoresInvertColors
                style={{ position: 'absolute', width: S, height: S, left: inner / 2 - (257 * S) / 512, top: inner / 2 - (170 * S) / 512 }} />
            </View>
            <View style={{ position: 'absolute', right: -12, bottom: -6, width: 36, height: 36, borderRadius: 18, borderWidth: 3, borderColor: L.chipBorder,
              backgroundColor: connecting ? L.ok : L.accent, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#FFFFFF', fontSize: connecting ? 18 : 15, fontWeight: '800', includeFontPadding: false }}>{connecting ? '✓' : media === 'video' ? '📷' : '🎤'}</Text>
            </View>
          </View>
        </View>
        <Text style={{ color: L.kind, fontSize: 14, fontWeight: '700', marginTop: 14 }}>{media === 'video' ? 'ভিডিও সেশন' : 'অডিও সেশন'}</Text>
        <Text style={{ color: L.title, fontSize: 25, fontWeight: '800', textAlign: 'center', marginTop: 8 }}>{connecting ? 'শ্রোতা পাওয়া গেছে' : 'আপনার জন্য একজন শ্রোতা খোঁজা হচ্ছে'}</Text>
        <Text style={{ color: L.sub, fontSize: 15.5, textAlign: 'center', marginTop: 10, lineHeight: 23 }}>{sub}</Text>
        {freeText ? (
          <View style={{ marginTop: 20, backgroundColor: L.freeBg, borderColor: L.freeBorder, borderWidth: 1.5, borderRadius: 999, paddingVertical: 6, paddingHorizontal: 16 }}>
            <Text style={{ color: L.freeText, fontSize: 15, fontWeight: '800' }}>{`🎁 ${freeText}`}</Text>
          </View>
        ) : null}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="বাতিল করুন" onPress={onCancel}
        style={{ height: 52, borderRadius: 26, borderWidth: 2, borderColor: L.cancelBorder, backgroundColor: L.cancelBg, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: L.cancelText, fontSize: 17, fontWeight: '700' }}>বাতিল করুন</Text>
      </Pressable>
    </View>
  );
}
