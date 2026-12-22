import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, View, type ViewStyle } from 'react-native';
import { colors } from './theme';

export function Btn({ label, onPress, kind = 'primary', disabled, busy, style }: {
  label: string; onPress: () => void; kind?: 'primary' | 'outline' | 'danger'; disabled?: boolean; busy?: boolean; style?: ViewStyle;
}) {
  const bg = kind === 'primary' ? colors.brand : kind === 'danger' ? colors.danger : colors.white;
  const fg = kind === 'outline' ? colors.brandDark : colors.white;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled || busy}
      style={[{ minHeight: 46, borderRadius: 14, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: bg,
        borderWidth: kind === 'outline' ? 1 : 0, borderColor: colors.brand, opacity: disabled || busy ? 0.5 : 1 }, style]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontWeight: '700', fontSize: 15 }}>{label}</Text>}
    </Pressable>
  );
}

export function Note({ text, tone = 'info' }: { text: string; tone?: 'info' | 'error' }) {
  return (
    <View style={{ padding: 10, borderRadius: 12, backgroundColor: tone === 'error' ? '#FFEDD5' : '#E0F2F1' }}>
      <Text style={{ color: tone === 'error' ? colors.danger : colors.brandDark, fontSize: 13 }}>{text}</Text>
    </View>
  );
}

export function Card({ children, onPress }: { children: ReactNode; onPress?: () => void }) {
  const body = (
    <View style={{ backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 4 }}>{children}</View>
  );
  return onPress ? <Pressable onPress={onPress}>{body}</Pressable> : body;
}

export const taka = (paisa: number) => `৳${(paisa / 100).toLocaleString('bn-BD', { maximumFractionDigits: 2 })}`;
