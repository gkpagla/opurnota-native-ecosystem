import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AppRole } from '../config';
import { useNav } from '../nav';
import { colors } from '../theme';

export function OnboardingGate({ role, logo, children }: { role: AppRole; logo?: number; children: ReactNode }) {
  const key = 'opurnota:intro:v1:' + role;
  const [seen, setSeen] = useState<boolean | null>(null);
  const [step, setStep] = useState(0);
  const { reset } = useNav();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(key).then(value => { if (active) setSeen(value === 'yes'); })
      .catch(() => { if (active) setSeen(false); });
    return () => { active = false; };
  }, [key]);
  function finish() {
    setSeen(true);
    reset({ name: 'login' });
    void AsyncStorage.setItem(key, 'yes').catch(() => undefined);
  }
  if (seen === null) return <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center' }}><ActivityIndicator color={colors.brand} /></View>;
  if (seen) return <>{children}</>;
  const slides = [
    { title: 'অপূর্ণতায় স্বাগতম', text: role === 'a' ? 'মনোযোগী শ্রোতার সঙ্গে কথা বলার জগতে আপনাকে স্বাগতম।' : 'মনোযোগ দিয়ে শুনুন এবং সম্মানজনক কথোপকথনে অংশ নিন।', symbol: '✦' },
    { title: 'কথা বলার সেশন', text: role === 'a' ? 'প্রস্তুত শ্রোতা বেছে নিয়ে অডিও বা ভিডিও সেশন শুরু করুন।' : 'প্রস্তুত হলে অডিও বা ভিডিও সেশনের অনুরোধ গ্রহণ করুন।', symbol: '◉' },
    { title: 'আপনার অ্যাকাউন্ট', text: 'লগইন করে প্রোফাইল, ওয়ালেট ও সহায়তার অপশন দেখুন।', symbol: '✓' },
  ];
  const slide = slides[step]!;
  return <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 20, paddingHorizontal: 24, gap: 18 }}>
    <Pressable accessibilityRole="button" accessibilityLabel="এড়িয়ে যান" onPress={finish} style={{ alignSelf: 'flex-end', minHeight: 44, justifyContent: "center", padding: 12 }}>
      <Text style={{ color: colors.brandDark, fontWeight: '700' }}>এড়িয়ে যান</Text>
    </Pressable>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 18 }}>
      <View style={{ width: 150, height: 150, borderRadius: 42, backgroundColor: '#0E8679', justifyContent: 'center', alignItems: 'center' }}>
        {logo !== undefined ? <Image source={logo} style={{ width: 82, height: 82, borderRadius: 20 }} /> : <Text style={{ color: '#FFFFFF', fontSize: 48 }}>{slide.symbol}</Text>}
      </View>
      <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 27, fontWeight: '800', textAlign: 'center' }}>{slide.title}</Text>
      <Text style={{ color: colors.textSoft, fontSize: 16, lineHeight: 25, textAlign: 'center' }}>{slide.text}</Text>
    </ScrollView>
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
      {slides.map((item, i) => <View key={item.title} style={{ height: 8, width: i === step ? 26 : 8, borderRadius: 8, backgroundColor: i === step ? '#F97316' : colors.border }} />)}
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel={step === 2 ? "লগইনে যান" : "পরবর্তী"} onPress={() => step === 2 ? finish() : setStep(step + 1)}
      style={{ minHeight: 52, borderRadius: 16, backgroundColor: '#0E8679', alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 16 }}>{step === 2 ? 'লগইনে যান' : 'পরবর্তী'}</Text>
    </Pressable>
  </View>;
}

