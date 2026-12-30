import { useEffect, useRef } from 'react';
import { Animated, Easing, View, type ViewStyle } from 'react-native';
import { MicIcon } from '../icons';

/** Shared look of the admin call screens (violet). Plain Views + Animated only, so it works over OTA. */
export const CALL_VIOLET = { dark: '#1E0B4B', mid: '#3B1B86', light: '#5B2DB8', accent: '#C4B5FD' };

/** Soft "gradient": a dark base with large translucent glows on top. No gradient library needed. */
export function CallBackdrop({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return (
    <View style={[{ flex: 1, backgroundColor: CALL_VIOLET.dark, overflow: 'hidden' }, style]}>
      <View style={{ position: 'absolute', top: -140, left: -90, width: 520, height: 520, borderRadius: 260, backgroundColor: CALL_VIOLET.light, opacity: 0.35 }} />
      <View style={{ position: 'absolute', top: 40, right: -160, width: 420, height: 420, borderRadius: 210, backgroundColor: CALL_VIOLET.mid, opacity: 0.55 }} />
      <View style={{ position: 'absolute', bottom: -180, left: -60, width: 520, height: 520, borderRadius: 260, backgroundColor: '#12062E', opacity: 0.7 }} />
      {children}
    </View>
  );
}

/** Gentle expanding rings behind the avatar while the call is ringing. */
export function PulseRings({ size, active, color = CALL_VIOLET.accent }: { size: number; active: boolean; color?: string }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) { a.setValue(0); return undefined; }
    const loop = Animated.loop(Animated.timing(a, { toValue: 1, duration: 2200, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [a, active]);
  if (!active) return null;
  const ring = (delay: number) => {
    const t = Animated.modulo(Animated.add(a, delay), 1);
    return (
      <Animated.View pointerEvents="none" style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: color,
        opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }), transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }) }] }} />
    );
  };
  return <>{ring(0)}{ring(0.5)}</>;
}

/** Handset drawn with Views. `down` turns it for "end call". */
export function HandsetIcon({ size = 30, color = '#fff', down }: { size?: number; color?: string; down?: boolean }) {
  const w = Math.max(2.5, size * 0.13);
  const armW = size * 0.86;
  const armH = size * 0.44;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: down ? '135deg' : '0deg' }] }}>
      <View style={{ width: armW, height: armH, transform: [{ rotate: '45deg' }, { translateY: -size * 0.1 }] }}>
        <View style={{ position: 'absolute', left: w * 0.5, right: w * 0.5, top: armH * 0.35, bottom: 0, borderLeftWidth: w, borderRightWidth: w, borderBottomWidth: w, borderColor: color, borderBottomLeftRadius: size * 0.3, borderBottomRightRadius: size * 0.3 }} />
        <View style={{ position: 'absolute', left: 0, top: 0, width: size * 0.36, height: armH * 0.44, borderRadius: w * 0.5, backgroundColor: color }} />
        <View style={{ position: 'absolute', right: 0, top: 0, width: size * 0.36, height: armH * 0.44, borderRadius: w * 0.5, backgroundColor: color }} />
      </View>
    </View>
  );
}

export function SpeakerIcon({ size = 26, color = '#fff' }: { size?: number; color?: string }) {
  const w = Math.max(1.8, size / 11);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', flexDirection: 'row' }}>
      <View style={{ width: size * 0.18, height: size * 0.32, backgroundColor: color, borderRadius: 1 }} />
      <View style={{ width: 0, height: 0, borderTopWidth: size * 0.26, borderBottomWidth: size * 0.26, borderRightWidth: size * 0.3, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderRightColor: color, marginLeft: -size * 0.02, transform: [{ rotate: '180deg' }] }} />
      <View style={{ width: size * 0.2, height: size * 0.4, marginLeft: size * 0.06, borderTopRightRadius: size, borderBottomRightRadius: size, borderRightWidth: w, borderColor: color }} />
      <View style={{ width: size * 0.2, height: size * 0.7, marginLeft: -size * 0.06, borderTopRightRadius: size, borderBottomRightRadius: size, borderRightWidth: w, borderColor: color }} />
    </View>
  );
}

/** Microphone with a slash when muted. */
export function MuteMicIcon({ size = 26, color = '#fff', muted }: { size?: number; color?: string; muted?: boolean }) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <MicIcon size={size} color={color} />
      {muted ? <View style={{ position: 'absolute', width: size * 1.15, height: Math.max(2, size / 11), backgroundColor: color, transform: [{ rotate: '-45deg' }] }} /> : null}
    </View>
  );
}
