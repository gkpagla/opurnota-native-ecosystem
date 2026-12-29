import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { DAILY_FREE_SECONDS } from '@opurnota/shared-core';
import { useSignedIn } from '../../../packages/native-ui/src/auth';
import { useCall } from '../../../packages/native-ui/src/call/CallProvider';
import { useNav } from '../../../packages/native-ui/src/nav';
import { dhakaToday, count } from '../../../packages/native-ui/src/format';
import { inAppBrowser } from './device';

const teal = '#0E8679';
const orange = '#F97316';
const ink = '#12302c';
const logo = require('../assets/icon.png') as number;

type Media = 'audio' | 'video';

/**
 * Home page for website visitors (a throw-away Guest account). Two big call buttons, one free minute per phone per day.
 * After the free minute is used the page asks to register (or log in) to talk again.
 */
export function VisitorHome({ onRegister, onLogin }: { onRegister: () => void; onLogin: () => void }) {
  const { supabase, profile } = useSignedIn();
  const nav = useNav();
  const { state, rates, startCall, onSettled } = useCall();
  const [freeUsed, setFreeUsed] = useState<number | null>(null);
  const [online, setOnline] = useState<{ audio: number; video: number } | null>(null);
  const inApp = inAppBrowser();

  const loadFree = async () => {
    const { data, error } = await supabase.from('daily_free_usage').select('used_seconds')
      .eq('user_id', profile.id).eq('usage_date', dhakaToday()).maybeSingle();
    if (!error) setFreeUsed(Number((data as { used_seconds?: number } | null)?.used_seconds ?? 0));
  };
  const loadOnline = async () => {
    const { data } = await supabase.rpc('online_listeners_by_media');
    if (Array.isArray(data)) {
      const rows = data as { accepts_audio: boolean; accepts_video: boolean }[];
      setOnline({ audio: rows.filter((r) => r.accepts_audio).length, video: rows.filter((r) => r.accepts_video).length });
    }
  };
  useEffect(() => {
    void loadFree(); void loadOnline();
    const t = setInterval(() => { void loadOnline(); void loadFree(); }, 15000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, profile.id]);
  useEffect(() => onSettled(() => { void loadFree(); void loadOnline(); }), [onSettled]); // eslint-disable-line react-hooks/exhaustive-deps

  const used = freeUsed !== null && freeUsed >= DAILY_FREE_SECONDS;
  const inCall = state.busy || state.active || Boolean(state.incoming);
  const open = (path: string) => nav.push({ name: 'policy', doc: path as 'terms' | 'privacy' | 'refund' });
  const chromeLink = `intent://${window.location.host}${window.location.pathname}#Intent;scheme=https;package=com.android.chrome;end`;

  const CallBtn = ({ media }: { media: Media }) => {
    const audio = media === 'audio';
    const color = audio ? teal : orange;
    const n = online?.[media];
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={audio ? 'অডিও কল শুরু করুন' : 'ভিডিও কল শুরু করুন'}
        disabled={inCall || !rates[media]} onPress={() => void startCall(media, undefined, false)}
        style={{ backgroundColor: color, borderRadius: 20, paddingVertical: 18, paddingHorizontal: 16, alignItems: 'center', gap: 2, opacity: inCall || !rates[media] ? 0.55 : 1, shadowColor: color, shadowOpacity: 0.3, shadowRadius: 10, elevation: 4 }}>
        <Text style={{ color: '#fff', fontSize: 20, fontWeight: '900' }}>{audio ? '✆ অডিও কল' : '▶ ভিডিও কল'}</Text>
        <Text style={{ color: 'rgba(255,255,255,0.95)', fontSize: 14, fontWeight: '700' }}>১ মিনিট ফ্রি</Text>
        {n !== undefined ? <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 12 }}>{n > 0 ? `${count(n)} জন এখন অনলাইনে` : 'এখন কেউ অনলাইনে নেই'}</Text> : null}
      </Pressable>
    );
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: '#EEF6F4' }} contentContainerStyle={{ padding: 18, gap: 16, maxWidth: 520, width: '100%', alignSelf: 'center', paddingTop: 36, paddingBottom: 36 }}>
      <View style={{ alignItems: 'center', gap: 8 }}>
        <Image source={logo} accessibilityIgnoresInvertColors style={{ width: 84, height: 84, borderRadius: 22 }} />
        <Text style={{ color: teal, fontSize: 26, fontWeight: '900' }}>অপূর্ণতা</Text>
        <Text style={{ color: ink, fontSize: 21, fontWeight: '800', textAlign: 'center' }}>মন খুলে কথা বলুন</Text>
        <Text style={{ color: '#41605b', fontSize: 14, lineHeight: 21, textAlign: 'center' }}>নিরাপদ ও গোপনীয় পরিবেশে একজন শ্রোতার সাথে কথা বলুন। যিনি আগে ধরবেন তাঁর সাথেই সংযুক্ত হবেন।</Text>
      </View>

      {inApp ? (
        <View style={{ backgroundColor: '#FFF4E5', borderRadius: 16, padding: 14, gap: 8, borderWidth: 1, borderColor: '#FBD38D' }}>
          <Text style={{ color: '#9A3412', fontWeight: '800' }}>Facebook-এর ভেতরে কলের মাইক চলে না</Text>
          <Text style={{ color: '#7C2D12', lineHeight: 20 }}>কল করতে এই পাতাটি Chrome-এ খুলুন।</Text>
          <Pressable accessibilityRole="button" onPress={() => { window.location.href = chromeLink; }} style={{ backgroundColor: orange, borderRadius: 12, paddingVertical: 12, alignItems: 'center' }}>
            <Text style={{ color: '#fff', fontWeight: '800' }}>Chrome-এ খুলুন</Text>
          </Pressable>
        </View>
      ) : null}

      {used && !inCall ? (
        <View style={{ backgroundColor: '#fff', borderRadius: 20, padding: 18, gap: 10, shadowColor: '#000', shadowOpacity: 0.07, shadowRadius: 8, elevation: 2 }}>
          <Text style={{ fontSize: 40, textAlign: 'center' }}>✅</Text>
          <Text style={{ color: ink, fontSize: 19, fontWeight: '800', textAlign: 'center' }}>আপনার ফ্রি ১ মিনিট শেষ</Text>
          <Text style={{ color: '#41605b', textAlign: 'center', lineHeight: 21 }}>আবার কথা বলতে রেজিস্ট্রেশন করুন। রেজিস্ট্রেশনের পর টাকা যোগ করে কল করতে পারবেন। আগামীকাল থেকে প্রতিদিন নিয়ম অনুযায়ী ফ্রি সময় পাবেন।</Text>
          <Pressable accessibilityRole="button" onPress={onRegister} style={{ backgroundColor: orange, borderRadius: 14, paddingVertical: 16, alignItems: 'center' }}>
            <Text style={{ color: '#fff', fontWeight: '900', fontSize: 17 }}>রেজিস্ট্রেশন করে আবার কথা বলুন</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onLogin} style={{ borderColor: teal, borderWidth: 2, borderRadius: 14, paddingVertical: 14, alignItems: 'center' }}>
            <Text style={{ color: teal, fontWeight: '800', fontSize: 16 }}>আগে থেকে অ্যাকাউন্ট আছে? লগইন করুন</Text>
          </Pressable>
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          <CallBtn media="audio" />
          <CallBtn media="video" />
          <Text style={{ color: '#41605b', fontSize: 12.5, textAlign: 'center' }}>শুধু ১৮+ দের জন্য</Text>
        </View>
      )}

      {!inCall && state.status ? <Text style={{ color: ink, textAlign: 'center', fontWeight: '700' }}>{state.status}</Text> : null}
      {!inCall && state.receipt ? <Text style={{ color: '#41605b', textAlign: 'center' }}>{state.receipt}</Text> : null}

      {!used ? (
        <View style={{ alignItems: 'center', gap: 6 }}>
          <Pressable accessibilityRole="button" onPress={onLogin}><Text style={{ color: teal, fontWeight: '800' }}>অ্যাকাউন্ট আছে? লগইন করুন</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={onRegister}><Text style={{ color: '#41605b', textDecorationLine: 'underline' }}>নতুন রেজিস্ট্রেশন</Text></Pressable>
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 16, flexWrap: 'wrap', marginTop: 4 }}>
        {([['terms', 'শর্তাবলি'], ['privacy', 'গোপনীয়তা নীতি'], ['refund', 'টাকা ফেরত নীতি']] as const).map(([k, l]) => (
          <Pressable key={k} accessibilityRole="link" onPress={() => open(k)}><Text style={{ color: '#6b8580', fontSize: 12.5, textDecorationLine: 'underline' }}>{l}</Text></Pressable>
        ))}
      </View>
    </ScrollView>
  );
}
