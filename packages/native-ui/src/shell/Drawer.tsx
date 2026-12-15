import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNav } from '../nav';
import { colors } from '../theme';

export interface DrawerItem {
  key: string;
  label: string;
  glyph: string;
  onPress: () => void;
  active?: boolean;
  /** Small grey label on the right, e.g. "পরীক্ষামূলক". */
  badge?: string;
}

export interface DrawerSection {
  title?: string;
  items: DrawerItem[];
}

/**
 * Left side menu for the Guest and Listener apps, in the same spirit as the admin panel sidebar:
 * a Deep Ocean panel that slides in over the page and holds every section of the app.
 * Pure React Native (Animated), so it needs no extra native dependency.
 */
export function SideDrawer({ sections, logo, name, roleLabel, footer, onSignOut, envLabel }: {
  sections: DrawerSection[];
  logo?: number;
  name: string;
  roleLabel: string;
  footer: string;
  envLabel?: string;
  onSignOut: () => void;
}) {
  const { drawerOpen, closeDrawer } = useNav();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const panelWidth = Math.min(320, Math.round(width * 0.84));
  const progress = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(drawerOpen);

  useEffect(() => {
    if (drawerOpen) setMounted(true);
    Animated.timing(progress, {
      toValue: drawerOpen ? 1 : 0,
      duration: drawerOpen ? 240 : 180,
      easing: drawerOpen ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => { if (finished && !drawerOpen) setMounted(false); });
  }, [drawerOpen, progress]);

  if (!mounted) return null;
  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [-panelWidth, 0] });

  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} accessibilityViewIsModal>
      <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.scrim, opacity: progress }}>
        <Pressable accessibilityRole="button" accessibilityLabel="মেনু বন্ধ করুন" style={{ flex: 1 }} onPress={closeDrawer} />
      </Animated.View>
      <Animated.View style={{
        position: 'absolute', top: 0, bottom: 0, left: 0, width: panelWidth, transform: [{ translateX }],
        backgroundColor: colors.canopy, borderTopRightRadius: 28, borderBottomRightRadius: 28, overflow: 'hidden',
        shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 20, elevation: 16,
      }}>
        {/* Soft teal glow at the bottom of the panel, like the admin sidebar gradient. */}
        <View pointerEvents="none" style={{ position: 'absolute', left: -60, right: -60, bottom: -220, height: 360, borderRadius: 260, backgroundColor: colors.canopy2, opacity: 0.18 }} />
        <ScrollView contentContainerStyle={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16, paddingHorizontal: 14, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 6, marginBottom: 10 }}>
            {logo !== undefined
              ? <Image source={logo} style={{ width: 52, height: 52, borderRadius: 14 }} />
              : <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: colors.mint }} />}
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.white, fontSize: 18, fontWeight: '800' }}>অপূর্ণতা</Text>
              <Text style={{ color: colors.mintSoft, fontSize: 12, fontWeight: '600' }}>{roleLabel}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="মেনু বন্ধ করুন" onPress={closeDrawer} hitSlop={10}
              style={{ width: 44, height: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' }}>
              <Text style={{ color: colors.white, fontSize: 18, lineHeight: 20 }}>✕</Text>
            </Pressable>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, padding: 12, backgroundColor: 'rgba(255,255,255,0.08)', marginBottom: 8 }}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.mint, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: colors.canopy, fontWeight: '800', fontSize: 17 }}>{name.charAt(0) || 'অ'}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.white, fontWeight: '700', fontSize: 15 }}>{name}</Text>
              <Text style={{ color: colors.onDeep, fontSize: 12, opacity: 0.8 }}>{envLabel ?? 'নিরাপদ ও গোপনীয়'}</Text>
            </View>
          </View>

          {sections.map((section, i) => (
            <View key={section.title ?? i} style={{ gap: 2, marginTop: i === 0 ? 0 : 8 }}>
              {section.title ? (
                <Text style={{ color: colors.mintSoft, opacity: 0.7, fontSize: 11, fontWeight: '700', letterSpacing: 0.6, paddingHorizontal: 10, marginBottom: 2 }}>{section.title}</Text>
              ) : null}
              {section.items.map((item) => (
                <Pressable key={item.key} accessibilityRole="menuitem" accessibilityLabel={item.label} accessibilityState={{ selected: Boolean(item.active) }} onPress={item.onPress}
                  style={({ pressed }) => ({
                    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46, borderRadius: 14, paddingHorizontal: 10,
                    backgroundColor: item.active ? 'rgba(255,255,255,0.15)' : pressed ? 'rgba(255,255,255,0.08)' : 'transparent',
                  })}>
                  <View style={{ width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: item.active ? colors.mint : 'rgba(255,255,255,0.08)' }}>
                    <Text style={{ color: item.active ? colors.canopy : colors.onDeep, fontSize: 14, fontWeight: '800' }}>{item.glyph}</Text>
                  </View>
                  <Text style={{ flex: 1, color: item.active ? colors.white : 'rgba(255,255,255,0.82)', fontSize: 15, fontWeight: item.active ? '800' : '600' }}>{item.label}</Text>
                  {item.badge ? <Text style={{ color: colors.mintSoft, fontSize: 10, opacity: 0.75 }}>{item.badge}</Text> : null}
                </Pressable>
              ))}
            </View>
          ))}

          <Pressable accessibilityRole="button" accessibilityLabel="লগআউট" onPress={onSignOut}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46, borderRadius: 14, paddingHorizontal: 10, marginTop: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: pressed ? 'rgba(255,255,255,0.08)' : 'transparent' })}>
            <View style={{ width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(225,29,72,0.25)' }}>
              <Text style={{ color: '#FECDD3', fontSize: 14, fontWeight: '800' }}>←</Text>
            </View>
            <Text style={{ color: '#FECDD3', fontSize: 15, fontWeight: '700' }}>বের হয়ে যান</Text>
          </Pressable>
          <Text style={{ color: colors.onDeep, opacity: 0.55, fontSize: 11, textAlign: 'center', marginTop: 10 }}>{footer}</Text>
        </ScrollView>
      </Animated.View>
    </View>
  );
}
