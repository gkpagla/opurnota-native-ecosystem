import { Text, View } from 'react-native';

/** Line icons drawn with plain Views: no emoji, no icon font and no extra native library (same approach as native-ui/icons). */
type P = { size?: number; color: string };
const stroke = (size: number, k = 11) => Math.max(1.5, size / k);

export function BackIcon({ size = 22, color }: P) {
  const w = stroke(size, 9);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size * 0.5, height: size * 0.5, borderLeftWidth: w, borderBottomWidth: w, borderColor: color, transform: [{ rotate: '45deg' }], marginLeft: size * 0.16 }} />
    </View>
  );
}

export function PhoneIcon({ size = 20, color }: P) {
  const w = Math.max(2, size * 0.13);
  const armW = size * 0.8;
  const armH = size * 0.42;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: armW, height: armH, transform: [{ rotate: '45deg' }, { translateY: -size * 0.1 }] }}>
        <View style={{ position: 'absolute', left: w * 0.5, right: w * 0.5, top: armH * 0.35, bottom: 0, borderLeftWidth: w, borderRightWidth: w, borderBottomWidth: w, borderColor: color, borderBottomLeftRadius: size * 0.3, borderBottomRightRadius: size * 0.3 }} />
        <View style={{ position: 'absolute', left: 0, top: 0, width: size * 0.34, height: armH * 0.42, borderRadius: w * 0.45, backgroundColor: color }} />
        <View style={{ position: 'absolute', right: 0, top: 0, width: size * 0.34, height: armH * 0.42, borderRadius: w * 0.45, backgroundColor: color }} />
      </View>
    </View>
  );
}

export function ImageIcon({ size = 24, color }: P) {
  const w = stroke(size);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size * 0.9, height: size * 0.76, borderRadius: size * 0.16, borderWidth: w, borderColor: color }} />
      <View style={{ position: 'absolute', left: size * 0.24, top: size * 0.26, width: size * 0.16, height: size * 0.16, borderRadius: size * 0.08, backgroundColor: color }} />
      <View style={{ position: 'absolute', left: size * 0.2, bottom: size * 0.22, width: size * 0.3, height: size * 0.3, borderLeftWidth: w, borderTopWidth: w, borderColor: color, transform: [{ rotate: '45deg' }] }} />
    </View>
  );
}

export function CameraIcon({ size = 24, color }: P) {
  const w = stroke(size);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', top: size * 0.12, width: size * 0.34, height: size * 0.16, borderTopLeftRadius: size * 0.08, borderTopRightRadius: size * 0.08, borderWidth: w, borderBottomWidth: 0, borderColor: color }} />
      <View style={{ width: size * 0.92, height: size * 0.66, marginTop: size * 0.12, borderRadius: size * 0.14, borderWidth: w, borderColor: color, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: size * 0.34, height: size * 0.34, borderRadius: size * 0.17, borderWidth: w, borderColor: color }} />
      </View>
    </View>
  );
}

export function SendIcon({ size = 20, color }: P) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 0, height: 0, marginLeft: size * 0.1, borderTopWidth: size * 0.36, borderBottomWidth: size * 0.36, borderLeftWidth: size * 0.62, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: color }} />
    </View>
  );
}

export function SearchIcon({ size = 18, color }: P) {
  const w = stroke(size, 9);
  return (
    <View style={{ width: size, height: size }}>
      <View style={{ width: size * 0.66, height: size * 0.66, borderRadius: size * 0.33, borderWidth: w, borderColor: color }} />
      <View style={{ position: 'absolute', right: size * 0.04, bottom: size * 0.1, width: size * 0.3, height: w, borderRadius: w, backgroundColor: color, transform: [{ rotate: '45deg' }] }} />
    </View>
  );
}

export function ChatBubbleIcon({ size = 24, color, filled }: P & { filled?: boolean }) {
  const w = stroke(size);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size * 0.92, height: size * 0.7, borderRadius: size * 0.3, borderWidth: w, borderColor: color, backgroundColor: filled ? color : 'transparent', marginBottom: size * 0.1 }} />
      <View style={{ position: 'absolute', left: size * 0.18, bottom: size * 0.06, width: size * 0.2, height: size * 0.2, borderLeftWidth: w, borderBottomWidth: w, borderColor: color, backgroundColor: filled ? color : 'transparent', transform: [{ rotate: '-20deg' }] }} />
    </View>
  );
}

export function TakaIcon({ size = 24, color }: P) {
  const w = stroke(size);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: w, borderColor: color, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color, fontWeight: '800', fontSize: size * 0.56, lineHeight: size * 0.8, includeFontPadding: false }}>৳</Text>
    </View>
  );
}

export function PersonIcon({ size = 24, color }: P) {
  const w = stroke(size);
  return (
    <View style={{ width: size, height: size, alignItems: 'center' }}>
      <View style={{ width: size * 0.38, height: size * 0.38, borderRadius: size * 0.19, borderWidth: w, borderColor: color, marginTop: size * 0.04 }} />
      <View style={{ width: size * 0.78, height: size * 0.4, marginTop: size * 0.08, borderTopLeftRadius: size * 0.4, borderTopRightRadius: size * 0.4, borderWidth: w, borderBottomWidth: 0, borderColor: color }} />
    </View>
  );
}

export function CloseIcon({ size = 18, color }: P) {
  const w = stroke(size, 8);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', width: size, height: w, borderRadius: w, backgroundColor: color, transform: [{ rotate: '45deg' }] }} />
      <View style={{ position: 'absolute', width: size, height: w, borderRadius: w, backgroundColor: color, transform: [{ rotate: '-45deg' }] }} />
    </View>
  );
}

export function CheckIcon({ size = 18, color }: P) {
  const w = stroke(size, 8);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size * 0.62, height: size * 0.34, marginTop: -size * 0.1, borderLeftWidth: w, borderBottomWidth: w, borderColor: color, transform: [{ rotate: '-45deg' }] }} />
    </View>
  );
}
