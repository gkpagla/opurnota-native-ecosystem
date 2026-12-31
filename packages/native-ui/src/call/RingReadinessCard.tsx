import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, PermissionsAndroid, Platform, View } from 'react-native';
import { callNative, type CallReadiness } from '@opurnota/call-native';
import { Button, Card, H2, P } from '../ui';
import { ensureCallPermissions, hasCallPermissions } from './agora';

/**
 * Listener: checks what Android needs so sessions ring like a phone call with the app closed
 * or the phone locked, and opens the right settings page for anything missing.
 */
export function RingReadinessCard() {
  const [r, setR] = useState<CallReadiness | null>(null);
  const [media, setMedia] = useState(true);
  const [oemDone, setOemDone] = useState<boolean | null>(null);
  useEffect(() => { void AsyncStorage.getItem('ring_oem_done').then((v) => setOemDone(v === '1')).catch(() => setOemDone(false)); }, []);
  const load = useCallback(() => {
    if (callNative) setR(callNative.getReadiness());
    void hasCallPermissions('video').then(setMedia).catch(() => undefined);
  }, []);
  useEffect(() => {
    load();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') load(); });
    return () => sub.remove();
  }, [load]);
  if (!callNative || !r || Platform.OS !== 'android') return null;
  const native = callNative;

  const askNotifications = async () => {
    if (Number(Platform.Version) >= 33) {
      const res = await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS' as never);
      if (res !== PermissionsAndroid.RESULTS.GRANTED) native.openSettings('notifications');
    } else native.openSettings('notifications');
    load();
  };

  const missing = [
    !media && { label: 'মাইক ও ক্যামেরার অনুমতি দিন', run: () => void ensureCallPermissions('video').then(load) },
    !r.notifications && { label: 'নোটিফিকেশন চালু করুন', run: () => void askNotifications() },
    !r.fullScreen && { label: 'লক স্ক্রিনে ফুল-স্ক্রিন সেশনের অনুরোধ চালু করুন', run: () => native.openSettings('fullScreen') },
    !r.batteryUnrestricted && { label: 'ব্যাটারি সীমা তুলে দিন', run: () => native.openSettings('battery') },
  ].filter(Boolean) as { label: string; run: () => void }[];
  const oem = /xiaomi|redmi|poco|oppo|realme|vivo|huawei|honor|infinix|tecno|itel|oneplus/i.test(r.manufacturer);

  if (oemDone === null) return null;
  const oemPending = oem && !oemDone;
  if (missing.length === 0 && r.firebase && !oemPending) return null;
  return (
    <Card>
      <H2>অ্যাপ বন্ধ থাকলেও সেশন বাজবে</H2>
      <P soft small>ফোন কলের মতো রিং পেতে নিচের সেটিংগুলো ঠিক করুন। একবার করলেই হবে।</P>
      {!r.firebase && <P small>এই সংস্করণে অ্যাপ বন্ধ থাকলে রিং করার সুবিধা এখনো চালু হয়নি। অ্যাপ খোলা থাকলে রিং হবে।</P>}
      <View style={{ gap: 8 }}>
        {missing.map((m) => <Button key={m.label} variant="outline" label={m.label} onPress={m.run} />)}
        {oemPending && <Button variant="outline" label="অটো-স্টার্ট / ব্যাকগ্রাউন্ড চালু রাখুন" onPress={() => native.openSettings('app')} />}
        {oemPending && missing.length === 0 && <Button label="হয়ে গেছে" onPress={() => { setOemDone(true); void AsyncStorage.setItem('ring_oem_done', '1'); }} />}
      </View>
      {oemPending && <P soft small>{`${r.manufacturer} ফোনে অ্যাপ সেটিংসে "Autostart" চালু করুন এবং ব্যাটারি সেভার থেকে অপূর্ণতা বাদ দিন।`}</P>}
    </Card>
  );
}
