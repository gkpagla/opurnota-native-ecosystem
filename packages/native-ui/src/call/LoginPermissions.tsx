import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Modal, PermissionsAndroid, Platform, ScrollView, View, type Permission } from 'react-native';
import * as Location from 'expo-location';
import { callNative } from '@opurnota/call-native';
import { useSignedIn } from '../auth';
import { Button, Card, H2, P } from '../ui';
import { colors } from '../theme';
import { useCall } from './CallProvider';

type Missing = { key: 'app' | 'notifications' | 'fullScreen' | 'battery' | 'location'; label: string };

/** Per sign-in (and restored login) permission request. Denial never blocks app use.
 * Special permissions are Android settings screens, not runtime permission dialogs. */
export function LoginPermissions() {
  const { profile } = useSignedIn();
  const { state } = useCall();
  const [missing, setMissing] = useState<Missing[]>([]);
  const [dismissed, setDismissed] = useState(false);
  const [foregroundTick, setForegroundTick] = useState(0);
  const asked = useRef(false);
  const alive = useRef(true);
  const check = useCallback(async () => {
    if (!callNative || Platform.OS !== 'android') return;
    const r = callNative.getReadiness();
    const next: Missing[] = [];
    const mic = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
    const camera = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CAMERA);
    if (!r.notifications || r.chatAlerts === false) next.push({ key: 'notifications', label: 'নোটিফিকেশন, পপআপ ও শব্দ চালু করুন' });
    if (!mic || !camera) next.push({ key: 'app', label: 'মাইক ও ক্যামেরার অনুমতি দিন' });
    if (Number(Platform.Version) >= 31 && !(await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT))) {
      next.push({ key: 'app', label: 'ব্লুটুথ হেডসেটের জন্য কাছাকাছি ডিভাইসের অনুমতি দিন' });
    }
    if (!r.fullScreen) next.push({ key: 'fullScreen', label: 'লক স্ক্রিনে সেশনের অনুরোধ দেখানোর অনুমতি দিন' });
    if (!r.batteryUnrestricted) next.push({ key: 'battery', label: 'ব্যাটারি ব্যবহারের সীমা তুলে দিন' });
    const loc = await Location.getForegroundPermissionsAsync().catch(() => null);
    if (loc && loc.status !== 'granted') next.push({ key: 'location', label: 'আনুমানিক লোকেশন (প্রায় ১ কিমি) দিন। শুধু অ্যাডমিন দেখবেন, সেশন চলার সময় নেওয়া হয় না। না দিলেও অ্যাপ চলবে।' });
    if (alive.current) setMissing(next);
  }, []);
  useEffect(() => {
    alive.current = true;
    const sub = AppState.addEventListener('change', s => { if (s === 'active') { setForegroundTick(n => n + 1); void check(); } });
    return () => { alive.current = false; sub.remove(); };
  }, [check]);
  useEffect(() => {
    if (!callNative || Platform.OS !== 'android' || asked.current || state.incoming || state.active || state.busy || callNative.isDeviceLocked()) return;
    const timer = setTimeout(() => {
      if (AppState.currentState !== 'active') return;
      asked.current = true;
      void (async () => {
        const wanted: Permission[] = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, PermissionsAndroid.PERMISSIONS.CAMERA];
        if (Number(Platform.Version) >= 33) wanted.unshift(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        if (Number(Platform.Version) >= 31) wanted.push(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT);
        const denied: Permission[] = [];
        for (const p of wanted) if (!(await PermissionsAndroid.check(p))) denied.push(p);
        if (denied.length) await PermissionsAndroid.requestMultiple(denied);
        await check();
      })().catch(() => void check());
    }, 1000);
    return () => clearTimeout(timer);
  }, [profile.id, state.incoming, state.active, state.busy, check, foregroundTick]);
  return <Modal visible={!dismissed && missing.length > 0 && !state.incoming && !state.active && !state.busy}
    animationType="slide" onRequestClose={() => setDismissed(true)}>
    <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 16, backgroundColor: colors.bg }}>
      <H2>সেশন ও বার্তার অনুমতি</H2>
      <P>ফোন লক থাকলেও সেশন, বার্তা ও অনলাইন সংযোগ পেতে অনুমতিগুলো চালু করুন। না দিলেও অ্যাপ ব্যবহার করতে পারবেন। পরের লগইনে আবার মনে করিয়ে দেওয়া হবে।</P>
      {missing.map(item => <Card key={item.label}>
        <P bold>{item.label}</P>
        <Button label={item.key === 'location' ? 'লোকেশন অনুমতি দিন' : 'সেটিংসে গিয়ে চালু করুন'} variant="outline" onPress={() => {
          if (item.key !== 'location') { callNative?.openSettings(item.key); return; }
          void Location.requestForegroundPermissionsAsync().then(r => { if (r.status !== 'granted' && !r.canAskAgain) callNative?.openSettings('app'); void check(); }).catch(() => undefined);
        }} />
      </Card>)}
      <View><Button label="এখন নয়" variant="outline" onPress={() => setDismissed(true)} /></View>
    </ScrollView>
  </Modal>;
}
