import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, View, type ViewStyle } from 'react-native';
import { avatarColor, colors } from './theme';

export function Btn({ label, onPress, kind = 'primary', disabled, busy, style }: {
  label: string; onPress: () => void; kind?: 'primary' | 'outline' | 'danger'; disabled?: boolean; busy?: boolean; style?: ViewStyle;
}) {
  const bg = kind === 'primary' ? colors.brand : kind === 'danger' ? colors.danger : colors.white;
  const fg = kind === 'outline' ? colors.brandDark : colors.white;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled || busy}
      style={[{ minHeight: 48, borderRadius: 24, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: bg,
        borderWidth: kind === 'outline' ? 1.5 : 0, borderColor: colors.brand, opacity: disabled || busy ? 0.5 : 1 }, style]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontWeight: '700', fontSize: 15 }}>{label}</Text>}
    </Pressable>
  );
}

export function Note({ text, tone = 'info' }: { text: string; tone?: 'info' | 'error' }) {
  return (
    <View style={{ padding: 10, borderRadius: 14, backgroundColor: tone === 'error' ? '#FFEDD5' : colors.brandSoft }}>
      <Text style={{ color: tone === 'error' ? colors.danger : colors.brandDark, fontSize: 13 }}>{text}</Text>
    </View>
  );
}

export function Card({ children, onPress }: { children: ReactNode; onPress?: () => void }) {
  const body = (
    <View style={{ backgroundColor: colors.card, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 4 }}>{children}</View>
  );
  return onPress ? <Pressable onPress={onPress}>{body}</Pressable> : body;
}

export function Avatar({ name, seed, size = 46 }: { name: string; seed: string; size?: number }) {
  const letter = Array.from(name.trim())[0] ?? '?';
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: avatarColor(seed), alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: colors.white, fontWeight: '800', fontSize: size * 0.42 }}>{letter.toUpperCase()}</Text>
    </View>
  );
}

export const taka = (paisa: number) => `৳${(paisa / 100).toLocaleString('bn-BD', { maximumFractionDigits: 2 })}`;
export const roleLabel = (role: string) => (role === 'b' ? 'শ্রোতা' : role === 'a' ? 'গেস্ট' : '');
