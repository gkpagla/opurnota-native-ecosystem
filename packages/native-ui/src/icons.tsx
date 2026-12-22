import { View } from 'react-native';

/** Line icons drawn with plain Views (no emoji / font glyphs, no extra native library, so they work over OTA). */
type P = { size?: number; color: string };

export function PowerIcon({ size = 28, color }: P) {
  const w = Math.max(2, Math.round(size / 10));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: w, borderColor: color, borderTopColor: 'transparent' }} />
      <View style={{ position: 'absolute', top: 0, width: w, height: size * 0.5, borderRadius: w / 2, backgroundColor: color }} />
    </View>
  );
}

export function MicIcon({ size = 18, color }: P) {
  const w = Math.max(1.5, size / 11);
  return (
    <View style={{ width: size, height: size, alignItems: 'center' }}>
      <View style={{ width: size * 0.38, height: size * 0.58, borderRadius: size * 0.19, borderWidth: w, borderColor: color }} />
      <View style={{ position: 'absolute', top: size * 0.3, width: size * 0.7, height: size * 0.4, borderBottomLeftRadius: size * 0.35, borderBottomRightRadius: size * 0.35, borderWidth: w, borderTopWidth: 0, borderColor: color }} />
      <View style={{ position: 'absolute', top: size * 0.7, width: w, height: size * 0.14, backgroundColor: color }} />
      <View style={{ position: 'absolute', top: size * 0.84, width: size * 0.34, height: w, borderRadius: w, backgroundColor: color }} />
    </View>
  );
}

export function VideoIcon({ size = 18, color }: P) {
  const w = Math.max(1.5, size / 11);
  return (
    <View style={{ width: size, height: size, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size * 0.6, height: size * 0.5, borderRadius: size * 0.12, borderWidth: w, borderColor: color }} />
      <View style={{ width: 0, height: 0, marginLeft: 1, borderTopWidth: size * 0.2, borderBottomWidth: size * 0.2, borderRightWidth: size * 0.3, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderRightColor: color }} />
    </View>
  );
}

export function CheckCircleIcon({ size = 18, color, on = true }: P & { on?: boolean }) {
  const w = Math.max(1.5, size / 11);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: w, borderColor: color, alignItems: 'center', justifyContent: 'center' }}>
      {on ? <View style={{ width: size * 0.4, height: size * 0.22, marginTop: -size * 0.06, borderLeftWidth: w, borderBottomWidth: w, borderColor: color, transform: [{ rotate: '-45deg' }] }} /> : null}
    </View>
  );
}

export function BellIcon({ size = 20, color }: P) {
  const w = Math.max(1.5, size / 11);
  return (
    <View style={{ width: size, height: size, alignItems: 'center' }}>
      <View style={{ marginTop: size * 0.06, width: size * 0.66, height: size * 0.62, borderTopLeftRadius: size * 0.33, borderTopRightRadius: size * 0.33, borderWidth: w, borderBottomWidth: w, borderColor: color }} />
      <View style={{ width: size * 0.9, height: w, borderRadius: w, backgroundColor: color, marginTop: -w }} />
      <View style={{ width: size * 0.24, height: size * 0.13, borderBottomLeftRadius: size * 0.12, borderBottomRightRadius: size * 0.12, backgroundColor: color, marginTop: 1 }} />
    </View>
  );
}

export function ChatIcon({ size = 20, color }: P) {
  const w = Math.max(1.5, size / 11);
  return (
    <View style={{ width: size, height: size }}>
      <View style={{ width: size, height: size * 0.74, borderRadius: size * 0.22, borderWidth: w, borderColor: color }} />
      <View style={{ position: 'absolute', left: size * 0.2, top: size * 0.62, width: size * 0.22, height: size * 0.22, borderLeftWidth: w, borderBottomWidth: w, borderColor: color, transform: [{ rotate: '-45deg' }], backgroundColor: 'transparent' }} />
    </View>
  );
}

export function WhatsAppIcon({ size = 20, color }: P) {
  const w = Math.max(1.5, size / 11);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: w, borderColor: color }} />
      <View style={{ position: 'absolute', left: size * 0.02, bottom: -size * 0.02, width: size * 0.26, height: size * 0.26, borderLeftWidth: w, borderBottomWidth: w, borderColor: color, transform: [{ rotate: '-20deg' }] }} />
      <View style={{ position: 'absolute', width: size * 0.38, height: size * 0.38, borderRadius: size * 0.19, backgroundColor: color }} />
    </View>
  );
}

export function TelegramIcon({ size = 20, color }: P) {
  const w = Math.max(1.5, size / 11);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: w, borderColor: color }} />
      <View style={{ width: size * 0.42, height: size * 0.42, borderTopWidth: w, borderRightWidth: w, borderColor: color, transform: [{ rotate: '45deg' }], marginLeft: -size * 0.1 }} />
    </View>
  );
}
