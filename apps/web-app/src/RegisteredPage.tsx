import { Pressable, ScrollView, Text, View } from 'react-native';
import { useEffect, useState } from 'react';
import { takeReferResult, type ReferResult } from '../../../packages/native-ui/src/refer';

const teal = '#0E8679';
const orange = '#F97316';

/**
 * Shown right after someone registers on the website: account created, download the app straight from here.
 * Guest registration gets the Guest app, Listener registration gets the Listener app (never the wrong one).
 */
export function RegisteredPage({ role, onContinue }: { role: 'a' | 'b'; onContinue: () => void }) {
  const app = role === 'b' ? 'listener' : 'guest';
  const appName = role === 'b' ? 'শ্রোতা অ্যাপ' : 'গেস্ট অ্যাপ';
  const [refer, setRefer] = useState<ReferResult | null>(null);
  // The account is created before the referrer link finishes, so look for the result for a few seconds.
  useEffect(() => {
    let alive = true; let tries = 0;
    const look = () => { void takeReferResult().then((r) => { if (!alive) return; if (r) setRefer(r); else if (++tries < 12) setTimeout(look, 700); }); };
    look();
    return () => { alive = false; };
  }, []);
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const iphone = /iPhone|iPad|iPod/i.test(ua);
  const android = /Android/i.test(ua);
  const download = `${window.location.origin}/get/${app}`;
  const openIntent = `intent://open#Intent;scheme=opurnota-${app};package=app.opurnota.${app};S.browser_fallback_url=${encodeURIComponent(download)};end`;
  const Box = ({ children }: { children: React.ReactNode }) => <View style={{ backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 8, shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 6 }}>{children}</View>;
  const Btn = ({ label, onPress, outline = false }: { label: string; onPress: () => void; outline?: boolean }) => (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ backgroundColor: outline ? '#fff' : orange, borderColor: outline ? teal : orange, borderWidth: 2, borderRadius: 14, paddingVertical: 16, alignItems: 'center' }}>
      <Text style={{ color: outline ? teal : '#fff', fontWeight: '800', fontSize: 17 }}>{label}</Text>
    </Pressable>
  );
  return (
    <ScrollView style={{ flex: 1, backgroundColor: '#EEF6F4' }} contentContainerStyle={{ padding: 18, gap: 14, maxWidth: 520, width: '100%', alignSelf: 'center' }}>
      <Box>
        <Text style={{ fontSize: 44, textAlign: 'center' }}>✅</Text>
        <Text style={{ fontSize: 22, fontWeight: '800', textAlign: 'center', color: '#12302c' }}>আপনার অ্যাকাউন্ট তৈরি হয়েছে</Text>
        {refer?.ok ? <Text style={{ textAlign: 'center', color: teal, fontWeight: '700' }}>✓ রেফার যুক্ত হয়েছে: {refer.name}</Text> : null}
        {refer && !refer.ok ? <Text style={{ textAlign: 'center', color: '#c2570c' }}>রেফার যুক্ত হয়নি। {refer.error}</Text> : null}
        <Text style={{ textAlign: 'center', color: '#41605b' }}>{iphone ? 'আপনার iPhone-এ অ্যাপ ফাইল (APK) চলে না। ওয়েবেই পুরো সুবিধা পাবেন।' : `এখন এখান থেকে সরাসরি ${appName} ডাউনলোড করুন।`}</Text>
      </Box>
      {!iphone ? <Btn label={`⬇ ${appName} ডাউনলোড করুন`} onPress={() => { window.location.href = download; }} /> : null}
      {!iphone ? <Box>
        <Text style={{ fontWeight: '800', fontSize: 16, color: '#12302c' }}>কীভাবে ইনস্টল করবেন</Text>
        <Text style={{ color: '#41605b', lineHeight: 24 }}>১. ডাউনলোড শেষ হলে ফাইলটি খুলুন{'\n'}২. ফোন অনুমতি চাইলে "Allow" দিয়ে "Install" চাপুন{'\n'}৩. অ্যাপ খুলে <Text style={{ fontWeight: '800' }}>একই ফোন নম্বর ও পিন</Text> দিয়ে লগইন করুন</Text>
        {!android ? <Text style={{ color: '#c2570c' }}>এই ফাইল শুধু Android ফোনে ইনস্টল হয়। কম্পিউটারে ডাউনলোড করলে ফাইলটি ফোনে পাঠিয়ে খুলুন, অথবা ফোন থেকে এই পাতা খুলুন।</Text> : null}
      </Box> : null}
      {android ? <Btn outline label="অ্যাপ ইনস্টল করা থাকলে: অ্যাপ খুলুন" onPress={() => { window.location.href = openIntent; }} /> : null}
      <Btn outline label="ওয়েবেই ব্যবহার করুন" onPress={onContinue} />
    </ScrollView>
  );
}
