import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { setPushActive } from '../shims/ring';

const supported = () => typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent);
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Same flow as the live website: the push server (/api/push) wakes the phone for an incoming session even when the tab is closed. */
async function subscribe(supabase: SupabaseClient, ask: boolean): Promise<boolean> {
  if (!supported()) return false;
  const permission = ask && Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (permission !== 'granted') return false;
  const response = await fetch('/api/push', { cache: 'no-store' });
  if (!response.ok) return false;
  const { publicKey } = await response.json();
  if (typeof publicKey !== 'string') return false;
  const registration = await navigator.serviceWorker.register('/sw.js');
  const worker = registration.active ? registration : await navigator.serviceWorker.ready;
  let subscription = await worker.pushManager.getSubscription();
  if (subscription) {
    const bytes = subscription.options.applicationServerKey;
    const current = bytes
      ? btoa(Array.from(new Uint8Array(bytes), (v) => String.fromCharCode(v)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
      : '';
    if (current !== publicKey) {
      if (!ask || !(await subscription.unsubscribe())) return false;
      subscription = null;
    }
  }
  subscription ??= await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  const { endpoint, keys } = subscription.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth) return false;
  const { error } = await supabase.rpc('save_push_subscription', { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth });
  return !error;
}

export function WebPush({ supabase, role }: { supabase: SupabaseClient; role: 'a' | 'b' }) {
  const [perm, setPerm] = useState<string>(() => (supported() ? Notification.permission : 'unsupported'));
  useEffect(() => {
    if (perm === 'granted') void subscribe(supabase, false).then(setPushActive).catch(() => setPushActive(false));
  }, [supabase, perm]);
  if (role !== 'b' || perm === 'granted' || perm === 'denied') return null;
  const needsInstall = perm === 'unsupported' && isIos() && !standalone();
  if (perm === 'unsupported' && !needsInstall) return null;
  return (
    <View style={styles.bar}>
      <Text style={styles.text}>
        {needsInstall
          ? 'iPhone-এ সেশনের অনুরোধ এলে বাজার জন্য: Safari-তে Share চেপে "Add to Home Screen" করে সেখান থেকে খুলুন।'
          : 'ট্যাব বন্ধ থাকলেও সেশনের অনুরোধ এলে বাজার জন্য নোটিফিকেশন চালু করুন।'}
      </Text>
      {needsInstall ? null : (
        <Pressable style={styles.btn} onPress={() => void subscribe(supabase, true).then((ok) => { setPushActive(ok); setPerm(Notification.permission); })}>
          <Text style={styles.btnText}>চালু করুন</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: '#FFF4E5' },
  text: { flex: 1, color: '#7A4A00', fontSize: 13 },
  btn: { backgroundColor: '#F97316', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 6 },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
});
