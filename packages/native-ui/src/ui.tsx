import { createContext, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Image,
  Keyboard,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  Vibration,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useOptionalNav } from './nav';
import { colors, currentScheme, radius } from './theme';

/** Short feedback uses the vibration permission already present in both Android apps. */
function pressFeedback() {
  if (Platform.OS === 'android') Vibration.vibrate(8);
}

function ScreenContent({ children }: { children: ReactNode }) {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    let active = true;
    let animation: Animated.CompositeAnimation | undefined;
    void AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (!active || reduced) return;
      opacity.setValue(0.88);
      animation = Animated.timing(opacity, { toValue: 1, duration: 150, useNativeDriver: true });
      animation.start();
    }).catch(() => undefined);
    return () => { active = false; animation?.stop(); };
  }, [opacity]);
  return <Animated.View style={{ flex: 1, opacity }}>{children}</Animated.View>;
}

/** Lets a form scroll a field into view (red error fields). Provided by Screen; null elsewhere. */
export const ScrollCtx = createContext<{ reveal: (node: { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null) => void } | null>(null);

export function Screen({ title, subtitle, children, onRefresh, refreshing = false, onBack, right, fill = false, deep = false }: {
  fill?: boolean;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  onBack?: () => void;
  right?: ReactNode;
  /** Deep Ocean header that flows into a <Canopy> at the top of the page (home screens). */
  deep?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const nav = useOptionalNav();
  const showMenu = !onBack && Boolean(nav?.hasDrawer);
  const st = getStyles();
  const root = useRef<ComponentRef<typeof View>>(null);
  const keyboard = useKeyboardInset(root);
  const sv = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const reveal = useRef({ reveal: (node: { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null) => { node?.measureInWindow((_x, y) => sv.current?.scrollTo({ y: Math.max(0, offset.current + y - 140), animated: true })); } }).current;
  return (
    <ScrollCtx.Provider value={reveal}>
    <View ref={root} style={[st.screen, { paddingTop: deep ? 0 : insets.top, paddingBottom: Math.max(insets.bottom, keyboard) }]}>
      {title !== undefined && (
        <View style={[st.header, deep && st.headerDeep, deep && { paddingTop: insets.top + 12, gap: 6, paddingHorizontal: 12 }]}>
          {onBack && (
            <Pressable accessibilityRole="button" accessibilityLabel="পেছনে যান" onPress={onBack} hitSlop={12} style={[st.iconBtn, deep && st.iconBtnDeep]}>
              <Text style={[st.backText, deep && { color: colors.white }]}>‹</Text>
            </Pressable>
          )}
          {showMenu && nav && <MenuButton onPress={nav.openDrawer} light={deep} />}
          {deep && !onBack ? <BrandLogo size={40} /> : null}
          <View style={{ flex: 1, minWidth: 56 }}>
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.15} numberOfLines={1} style={[st.headerTitle, deep && { color: colors.white }]}>{title}</Text>
            {subtitle ? <Text maxFontSizeMultiplier={1.15} numberOfLines={1} style={[st.headerSub, deep && { color: colors.mint, fontWeight: '600' }]}>{subtitle}</Text> : null}
          </View>
          {right}
        </View>
      )}
      <ScreenContent>{fill ? <View style={{ flex: 1, padding: 12, paddingBottom: 12 }}>{children}</View> : <ScrollView
        ref={sv}
        onScroll={(e) => { offset.current = e.nativeEvent.contentOffset.y; }}
        scrollEventThrottle={32}
        contentContainerStyle={[st.scroll, { paddingBottom: 40 }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.brand]} progressBackgroundColor={colors.card} /> : undefined}
      >
        {children}
      </ScrollView>}</ScreenContent>
    </View>
    </ScrollCtx.Provider>
  );
}

/**
 * Space the on-screen keyboard covers at the bottom of this view. Edge-to-edge Android (SDK 58) no longer
 * shrinks the window for the keyboard, so inputs at the bottom (chat box, send button) would hide behind it.
 * Measured against the view itself, so a phone that still resizes the window gets 0 and nothing doubles.
 */
export function useKeyboardInset(ref: { current: ComponentRef<typeof View> | null }) {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return; // iOS screens use KeyboardAvoidingView
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      const top = e.endCoordinates.screenY;
      ref.current?.measureInWindow((_x, y, _w, h) => setInset(Math.max(0, Math.round(y + h - top))));
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setInset(0));
    return () => { show.remove(); hide.remove(); };
  }, [ref]);
  return inset;
}

/** Hamburger button that opens the side menu. */
export function MenuButton({ onPress, light = false }: { onPress: () => void; light?: boolean }) {
  const st = getStyles();
  const bar = { width: 18, height: 2, borderRadius: 1, backgroundColor: light ? colors.white : colors.ink };
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="মেনু খুলুন" onPress={onPress} hitSlop={8}
      style={({ pressed }) => [st.iconBtn, light && st.iconBtnDeep, { gap: 4 }, pressed && { opacity: 0.7 }]}>
      <View style={bar} /><View style={[bar, { width: 13, alignSelf: 'flex-start', marginLeft: 11 }]} /><View style={bar} />
    </Pressable>
  );
}

/**
 * Curved Deep Ocean canopy: continues a `deep` Screen header into the page, with a rounded bottom edge.
 * Put it first inside a `<Screen deep>`. Content after it can overlap it with `<Dock>`.
 */
export function Canopy({ children }: { children: ReactNode }) {
  return <View style={getStyles().canopy}>{children}</View>;
}

/** A raised teal card that overlaps the bottom of the canopy (the call dock). Use light text inside. */
export function Dock({ children }: { children: ReactNode }) {
  return <View style={[getStyles().card, getStyles().dock]}>{children}</View>;
}

/** Small round-cornered icon tile with a glyph or a short label. */
export function IconTile({ glyph, tone = 'soft', size = 40 }: { glyph: string; tone?: 'soft' | 'deep' | 'mint'; size?: number }) {
  const bg = tone === 'deep' ? 'rgba(255,255,255,0.14)' : tone === 'mint' ? colors.mint : colors.tealSoft;
  const fg = tone === 'soft' ? colors.brandDark : colors.white;
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.32, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: fg, fontSize: size * 0.45, fontWeight: '800' }}>{glyph}</Text>
    </View>
  );
}

/** Tappable shortcut tile for home-screen grids. */
export function Tile({ glyph, label, sub, onPress }: { glyph: string; label: string; sub?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [getStyles().tile, pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] }]}>
      <IconTile glyph={glyph} />
      <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }} numberOfLines={2}>{label}</Text>
      {sub ? <Text style={{ color: colors.textSoft, fontSize: 12 }} numberOfLines={2}>{sub}</Text> : null}
    </Pressable>
  );
}

/** Section heading outside a card. */
export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4, paddingHorizontal: 2 }}>
      <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 16, fontWeight: '800' }}>{children}</Text>
      {action}
    </View>
  );
}

/** Status dot + label (online / busy / break). */
export function StatusPill({ label, tone }: { label: string; tone: 'green' | 'amber' | 'muted' }) {
  const fg = tone === 'green' ? colors.green : tone === 'amber' ? colors.amber : colors.muted;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: colors.tealSoft }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: fg }} />
      <Text style={{ color: fg, fontSize: 11, fontWeight: '700' }}>{label}</Text>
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
      onPress={() => { pressFeedback(); onPress(); }}
      disabled={disabled || busy}
      style={({ pressed }) => [getStyles().button, v.box, (disabled || busy) && { opacity: 0.5 }, pressed && { opacity: 0.8, transform: [{ scale: 0.98 }] }, style]}
    >
      {busy ? <ActivityIndicator color={v.text.color} /> : <Text style={[getStyles().buttonText, v.text]}>{label}</Text>}
    </Pressable>
  );
}

const buttonVariants = () => ({
  primary: { box: { backgroundColor: colors.brand }, text: { color: colors.white } },
  outline: { box: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.brand }, text: { color: colors.brandDark } },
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
    <View accessibilityRole={tone === 'error' ? 'alert' : undefined} style={[getStyles().banner, { backgroundColor: palette.bg, borderLeftWidth: 3, borderLeftColor: palette.fg }]}>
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

/** Inside a <ChipRow> chips keep their natural width (one line) instead of sharing the row. */
const ChipAutoWidth = createContext(false);

/**
 * A row of filter/choice chips. `scroll` = one line that scrolls sideways (many options, e.g. dates);
 * otherwise chips wrap onto the next line. Chips never squeeze their text letter by letter.
 */
export function ChipRow({ children, scroll = false, gap = 8, center = false }: { children: ReactNode; scroll?: boolean; gap?: number; center?: boolean }) {
  const body = <ChipAutoWidth.Provider value>{children}</ChipAutoWidth.Provider>;
  if (scroll) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap, paddingRight: 4 }} keyboardShouldPersistTaps="handled">
        {body}
      </ScrollView>
    );
  }
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap, justifyContent: center ? 'center' : 'flex-start' }}>{body}</View>;
}

export function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const auto = useContext(ChipAutoWidth);
  const st = getStyles();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => { pressFeedback(); onPress(); }}
      style={[st.chip, auto && st.chipAuto, active && { backgroundColor: colors.brandDark, borderColor: colors.brandDark }]}>
      <Text numberOfLines={auto ? 1 : 2} style={{ color: active ? colors.white : colors.brandDark, fontWeight: '700', fontSize: 13, textAlign: 'center' }}>{label}</Text>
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
  headerDeep: { backgroundColor: currentScheme() === 'dark' ? colors.bg : colors.canopy, borderBottomWidth: 0, paddingBottom: 10 },
  headerTitle: { fontSize: 20, fontWeight: '800', color: colors.ink },
  headerSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  iconBtn: {
    width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.tealSoft,
  },
  iconBtnDeep: { backgroundColor: 'rgba(16,53,66,0.7)', borderWidth: 1, borderColor: 'rgba(45,212,191,0.28)', width: 44, height: 44, borderRadius: 14 },
  backText: { fontSize: 30, lineHeight: 32, color: colors.brandDark, marginTop: -3 },
  scroll: { padding: 16, gap: 14, paddingBottom: 40 },
  card: {
    backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: 18, gap: 10,
    shadowColor: colors.shadow, shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 1,
  },
  cardDark: { backgroundColor: colors.deep, borderColor: 'rgba(94,234,212,0.2)' },
  canopy: {
    backgroundColor: colors.canopy, marginHorizontal: -16, marginTop: -16, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 64,
    borderBottomLeftRadius: 36, borderBottomRightRadius: 36, gap: 12,
  },
  dock: {
    marginTop: -62, backgroundColor: colors.canopy2, borderColor: 'rgba(110,231,183,0.25)', shadowOpacity: 0.16, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 6,
  },
  tile: {
    flexBasis: '47%', flexGrow: 1, backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
    padding: 14, gap: 8, minHeight: 104,
  },
  h2: { fontSize: 17, fontWeight: '800', color: colors.ink },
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
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8,
  },
  chipAuto: { flex: 0, flexGrow: 0, flexShrink: 0, minWidth: 64, paddingHorizontal: 14 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
});

/** The full Opurnota logo (heart, two people, "অপূর্ণতা"). Never cropped: square image, shown with `contain`. */
export function BrandLogo({ size = 40, round }: { size?: number; round?: number }) {
  const [failed, setFailed] = useState(false);
  const r = round ?? size * 0.3;
  if (failed) return <View style={{ width: size, height: size, borderRadius: r, backgroundColor: colors.mint, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#0B1926', fontSize: size * 0.5, fontWeight: '800' }}>অ</Text></View>;
  return <Image source={require('../assets/opurnota-logo-full.png')} accessibilityLabel="অপূর্ণতা লোগো" accessibilityIgnoresInvertColors resizeMode="contain" onError={() => setFailed(true)}
    style={{ width: size, height: size, borderRadius: r, backgroundColor: '#081327' }} />;
}

/** Square outlined header button (bell etc.) with an optional red count badge, as in the brand design. */
export function HeaderIcon({ glyph, label, onPress, badge }: { glyph: string | ReactNode; label: string; onPress: () => void; badge?: number }) {
  const st = getStyles();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={[st.iconBtn, st.iconBtnDeep]}>
      {typeof glyph === 'string' ? <Text style={{ color: colors.white, fontSize: 18 }}>{glyph}</Text> : glyph}
      {badge ? <View style={{ position: 'absolute', top: -6, right: -6, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: '#F43F5E', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
        <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '800' }}>{badge}</Text></View> : null}
    </Pressable>
  );
}
