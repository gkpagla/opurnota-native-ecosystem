import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, currentScheme, radius } from './theme';

export function Screen({ title, subtitle, children, onRefresh, refreshing = false, onBack, right, fill = false }: {
  fill?: boolean;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  onBack?: () => void;
  right?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[getStyles().screen, { paddingTop: insets.top }]}>
      {title !== undefined && (
        <View style={getStyles().header}>
          {onBack && (
            <Pressable accessibilityRole="button" accessibilityLabel="পেছনে যান" onPress={onBack} hitSlop={12} style={getStyles().backBtn}>
              <Text style={getStyles().backText}>‹</Text>
            </Pressable>
          )}
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={getStyles().headerTitle}>{title}</Text>
            {subtitle ? <Text style={getStyles().headerSub}>{subtitle}</Text> : null}
          </View>
          {right}
        </View>
      )}
      {fill ? <View style={{ flex: 1, padding: 12, paddingBottom: 12 }}>{children}</View> : <ScrollView
        contentContainerStyle={getStyles().scroll}
        keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.brand]} /> : undefined}
      >
        {children}
      </ScrollView>}
    </View>
  );
}

export function Card({ children, style, dark = false }: { children: ReactNode; style?: StyleProp<ViewStyle>; dark?: boolean }) {
  return <View style={[getStyles().card, dark && getStyles().cardDark, style]}>{children}</View>;
}

export function H2({ children, light = false }: { children: ReactNode; light?: boolean }) {
  return <Text accessibilityRole="header" style={[getStyles().h2, light && { color: colors.white }]}>{children}</Text>;
}

export function P({ children, soft = false, light = false, small = false, bold = false, style }: {
  children: ReactNode; soft?: boolean; light?: boolean; small?: boolean; bold?: boolean; style?: StyleProp<ViewStyle>;
}) {
  return (
    <Text style={[
      getStyles().p,
      soft && { color: colors.textSoft },
      light && { color: colors.onDeep },
      small && { fontSize: 12 },
      bold && { fontWeight: '700' },
      style as never,
    ]}>{children}</Text>
  );
}

export function Button({ label, onPress, disabled = false, busy = false, variant = 'primary', style }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  variant?: 'primary' | 'outline' | 'danger' | 'success' | 'ghost' | 'light';
  style?: StyleProp<ViewStyle>;
}) {
  const v = buttonVariants()[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [getStyles().button, v.box, (disabled || busy) && { opacity: 0.5 }, pressed && { opacity: 0.8 }, style]}
    >
      {busy ? <ActivityIndicator color={v.text.color} /> : <Text style={[getStyles().buttonText, v.text]}>{label}</Text>}
    </Pressable>
  );
}

const buttonVariants = () => ({
  primary: { box: { backgroundColor: colors.brand }, text: { color: colors.white } },
  outline: { box: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.brand }, text: { color: colors.brandDark } },
  danger: { box: { backgroundColor: colors.red }, text: { color: colors.white } },
  success: { box: { backgroundColor: colors.green }, text: { color: colors.white } },
  ghost: { box: { backgroundColor: colors.tealSoft }, text: { color: colors.brandDark } },
  light: { box: { backgroundColor: 'rgba(255,255,255,0.14)' }, text: { color: colors.white } },
});

export function Field({ label, error, secureToggle = false, ...input }: TextInputProps & {
  label: string; error?: string | null; secureToggle?: boolean;
}) {
  const [hidden, setHidden] = useState(true);
  return (
    <View style={{ gap: 6 }}>
      <Text style={getStyles().label}>{label}</Text>
      <View>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor="#94A3B8"
          {...input}
          secureTextEntry={secureToggle ? hidden : input.secureTextEntry}
          style={[getStyles().input, error ? { borderColor: colors.danger } : null, secureToggle && { paddingRight: 72 }]}
        />
        {secureToggle && (
          <Pressable accessibilityRole="button" onPress={() => setHidden((h) => !h)} style={getStyles().eye} hitSlop={8}>
            <Text style={{ color: colors.brandDark, fontWeight: '600' }}>{hidden ? 'দেখান' : 'লুকান'}</Text>
          </Pressable>
        )}
      </View>
      {error ? <Text style={getStyles().fieldError}>{error}</Text> : null}
    </View>
  );
}

export function Banner({ text, tone = 'error' }: { text: string; tone?: 'error' | 'info' | 'success' }) {
  const palette = tone === 'error'
    ? { bg: colors.dangerBg, fg: colors.danger }
    : tone === 'success' ? { bg: '#DCFCE7', fg: colors.green } : { bg: colors.tealSoft, fg: colors.brandDark };
  return (
    <View accessibilityRole={tone === 'error' ? 'alert' : undefined} style={[getStyles().banner, { backgroundColor: palette.bg }]}>
      <Text style={{ color: palette.fg, fontSize: 14 }}>{text}</Text>
    </View>
  );
}

export function Loading() {
  return (
    <View style={[getStyles().screen, { alignItems: 'center', justifyContent: 'center' }]}>
      <ActivityIndicator size="large" color={colors.brand} />
    </View>
  );
}

export function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress}
      style={[getStyles().chip, active && { backgroundColor: colors.brandDark, borderColor: colors.brandDark }]}>
      <Text style={{ color: active ? colors.white : colors.brandDark, fontWeight: '700', fontSize: 12 }}>{label}</Text>
    </Pressable>
  );
}

export function Row({ left, right, sub }: { left: string; right?: string; sub?: string }) {
  return (
    <View style={getStyles().row}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontWeight: '600' }}>{left}</Text>
        {sub ? <Text style={{ color: colors.textSoft, fontSize: 12, marginTop: 2 }}>{sub}</Text> : null}
      </View>
      {right ? <Text style={{ color: colors.text, fontWeight: '800' }}>{right}</Text> : null}
    </View>
  );
}

export function LinkText({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" onPress={onPress} hitSlop={8}>
      <Text style={{ color: colors.brandDark, fontWeight: '700', textDecorationLine: 'underline' }}>{label}</Text>
    </Pressable>
  );
}

const styleCache: Partial<Record<string, ReturnType<typeof buildStyles>>> = {};
export function getStyles() {
  const key = currentScheme();
  return (styleCache[key] ??= buildStyles());
}

const buildStyles = () => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingVertical: 12,
    backgroundColor: colors.header, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  headerTitle: { fontSize: 20, fontWeight: '800', color: '#134E4A' },
  headerSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  backBtn: { paddingRight: 6 },
  backText: { fontSize: 32, lineHeight: 32, color: colors.brandDark },
  scroll: { padding: 16, gap: 14, paddingBottom: 40 },
  card: {
    backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: 18, gap: 10,
  },
  cardDark: { backgroundColor: colors.deep, borderColor: 'rgba(94,234,212,0.2)' },
  h2: { fontSize: 17, fontWeight: '800', color: '#134E4A' },
  p: { fontSize: 14, color: colors.text, lineHeight: 21 },
  button: { minHeight: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  buttonText: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
  label: { fontSize: 14, fontWeight: '600', color: colors.text },
  input: {
    minHeight: 50, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.input,
    paddingHorizontal: 14, fontSize: 16, color: colors.text,
  },
  eye: { position: 'absolute', right: 14, top: 0, bottom: 0, justifyContent: 'center' },
  fieldError: { color: colors.danger, fontSize: 12 },
  banner: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  chip: {
    flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.tealSoft,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#CBD5E1',
  },
});
