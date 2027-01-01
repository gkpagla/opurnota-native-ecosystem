import { ChatIcon } from './icons';
import { TELEGRAM_PNG, WHATSAPP_PNG } from './support-icons';
import { useSignedIn } from './auth';
import { useNav } from './nav';
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import { callNative } from '@opurnota/call-native';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, AppState, Image, Linking, Modal, Platform, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  readUpdateManifest, updateManifestPath, updateStatus,
  type ReleaseApp, type ReleaseChannel, type UpdateStatus, type UpdateManifest,
} from '@opurnota/shared-core';
import type { AppRole } from './config';
import { colors } from './theme';
import { Button, Card, H2, P, Screen } from './ui';

declare const process: { env: Record<string, string | undefined> };

/** Check the APK manifest at most this often while the app stays open. */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/** APKs live on our own Cloudflare Worker (the GitHub repo can stay private). */
const DEFAULT_DOWNLOAD_BASE = 'https://opurnota-ota.opurnota-bd.workers.dev/dl';

interface ReleaseInfo { app: ReleaseApp; channel: ReleaseChannel; manifestUrl: string | null }

/**
 * Where this build looks for a newer APK. Both values are inlined at build time by the release
 * workflow. Development builds (no channel or no base URL) never check.
 */
function releaseInfo(role: AppRole): ReleaseInfo | null {
  const channel = process.env.EXPO_PUBLIC_RELEASE_CHANNEL;
  const base = (process.env.EXPO_PUBLIC_DOWNLOAD_BASE_URL || DEFAULT_DOWNLOAD_BASE).replace(/\/+$/, '');
  if (channel !== 'beta' && channel !== 'production') return null;
  const app: ReleaseApp = role === 'a' ? 'guest' : 'listener';
  return { app, channel, manifestUrl: /^https:\/\//.test(base) ? `${base}/${updateManifestPath(app, channel)}` : null };
}

function installedVersionCode(): number {
  const n = Number(Application.nativeBuildVersion ?? 0);
  return Number.isInteger(n) ? n : 0;
}

/** Newer APK (from the published latest.json) and a downloaded OTA (JS-only) update. */
export function useAppUpdates(role: AppRole) {
  const [apk, setApk] = useState<UpdateStatus>({ kind: 'none' });
  const [otaReady, setOtaReady] = useState(false);
  const lastCheck = useRef(0);
  const startedAt = useRef(Date.now());
  const otaRef = useRef(false);

  const check = useCallback(async () => {
    if (Date.now() - lastCheck.current < CHECK_EVERY_MS) return;
    lastCheck.current = Date.now();
    // Deliver call fixes even if the GitHub APK metadata lookup is slow.
    if (Updates.isEnabled && !__DEV__) {
      try {
        const found = await Updates.checkForUpdateAsync();
        if (found.isAvailable && (await Updates.fetchUpdateAsync()).isNew) {
          setOtaReady(true);
          // Just opened (user is still on the first screen): apply now, so nobody has to restart by hand.
          if (Date.now() - startedAt.current < 30_000) void Updates.reloadAsync();
        }
      } catch {
        // OTA server unreachable: the installed code keeps running.
      }
    }
    const info = releaseInfo(role);
    if (info) {
      try {
        const url = info.manifestUrl;
        if (url) {
          const res = await fetch(url, { headers: { 'cache-control': 'no-cache' } });
          if (res.ok) setApk(updateStatus(installedVersionCode(), readUpdateManifest(await res.json(), info)));
        }
      } catch {
        // Offline or the file is missing: try again next time. Never block the app for this.
      }
    }
  }, [role]);

  useEffect(() => {
    void check();
    let wasAway = false;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        void check();
        // Coming back after the app was in the background: a downloaded update is applied now.
        if (wasAway && otaRef.current) void Updates.reloadAsync();
        wasAway = false;
      } else if (s === 'background') wasAway = true;
    });
    return () => sub.remove();
  }, [check]);
  useEffect(() => { otaRef.current = otaReady; }, [otaReady]);

  return { apk, otaReady };
}

/** Full-screen "please wait" while an APK is downloaded and checked. */
function UpdatingOverlay({ visible }: { visible: boolean }) {
  return (
    <Modal visible={visible} transparent={false} animationType="fade" statusBarTranslucent onRequestClose={() => {}}>
      <View style={{ flex: 1, backgroundColor: colors.deep, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 16 }}>
        <ActivityIndicator size="large" color={colors.mint} />
        <Text style={{ color: colors.white, fontWeight: '800', fontSize: 20, textAlign: 'center' }}>আপডেট নেওয়া হচ্ছে…</Text>
        <Text style={{ color: colors.onDeep, fontSize: 14, textAlign: 'center' }}>
          অনুগ্রহ করে অপেক্ষা করুন। মোবাইল ও ইন্টারনেট চালু রাখুন, অ্যাপ বন্ধ করবেন না।
        </Text>
      </View>
    </Modal>
  );
}

export function HomeUpdateButton({ role, callBusy }: { role: AppRole; callBusy: boolean }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [installing, setInstalling] = useState(false);
  const checking = useRef(false);
  const callBusyRef = useRef(callBusy);
  callBusyRef.current = callBusy;
  const { isUpdatePending } = Updates.useUpdates();

  const refresh = async () => {
    if (checking.current || callBusyRef.current) return;
    checking.current = true;
    setBusy(true);
    setMessage('');
    try {
      const info = releaseInfo(role);
      let apkCheckFailed = false;
      const apk = await (async () => {
        if (!info) return null;
        const url = info.manifestUrl;
        if (!url) return null;
        const response = await fetch(url, { headers: { 'cache-control': 'no-cache' } });
        if (!response.ok) throw new Error('APK manifest unavailable');
        return updateStatus(installedVersionCode(), readUpdateManifest(await response.json(), info));
      })().catch(() => { apkCheckFailed = true; return null; });

      if (callBusyRef.current) {
        setMessage('সেশন শেষ হলে আবার চাপুন।');
        return;
      }
      if (apk && apk.kind !== 'none') {
        const m = apk.manifest;
        if (!callNative?.canInstallApk) {
          await Linking.openURL(m.apkUrl);
        } else {
          setInstalling(true);
          const result = await callNative.downloadAndInstallApk(m.apkUrl, m.sha256, m.sizeBytes, m.versionCode);
          setInstalling(false);
          if (result === 'permission_required') {
            setMessage('ইনস্টল করার অনুমতি দিয়ে আবার চাপুন।');
            callNative.openSettings('install');
          } else setMessage('ইনস্টল করতে ফোনের নির্দেশনা অনুসরণ করুন।');
        }
        return;
      }
      if (!Updates.isEnabled || __DEV__) {
        setMessage(apkCheckFailed ? 'নতুন সংস্করণ যাচাই করা যায়নি।' : 'এই সংস্করণে সরাসরি আপডেট চালু নেই।');
        return;
      }
      if (!isUpdatePending) {
        const update = await Updates.checkForUpdateAsync();
        if (!update.isAvailable) {
          setMessage(apkCheckFailed ? 'নতুন সংস্করণ যাচাই করা যায়নি। আবার চেষ্টা করুন।' : 'আপনার অ্যাপ হালনাগাদ আছে।');
          return;
        }
        await Updates.fetchUpdateAsync();
      }
      if (callBusyRef.current) {
        setMessage('সেশন শেষ হলে আবার চাপুন।');
        return;
      }
      await Updates.reloadAsync();
    } catch {
      setMessage('আপডেট নেওয়া যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।');
    } finally {
      setInstalling(false);
      checking.current = false;
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 4, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, paddingHorizontal: 10, paddingVertical: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ flex: 1, color: colors.textSoft, fontSize: 12 }}>কিছু সময় পর পর এখানে ক্লিক করুন।</Text>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy || callBusy, busy }}
          disabled={busy || callBusy} onPress={() => void refresh()}
          style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 6, opacity: busy || callBusy ? 0.5 : 1 }}>
          <Text style={{ color: colors.mint, fontWeight: '800', fontSize: 13 }}>{busy ? 'অপেক্ষা করুন…' : message.startsWith('আপডেট নেওয়া যায়নি') ? 'আবার চেষ্টা করুন' : 'আপডেট নিন'}</Text>
        </Pressable>
      </View>
      {message ? <View style={{ paddingBottom: 8 }}><P small soft>{message}</P></View> : null}
      <UpdatingOverlay visible={busy && installing} />
    </View>
  );
}

/**
 * Wraps the whole app. A required APK update replaces every screen with a download page;
 * an optional APK update or a downloaded OTA update shows a small dismissible card.
 */
export function AppUpdateGate({ role, children }: { role: AppRole; children: ReactNode }) {
  const { apk, otaReady } = useAppUpdates(role);
  const [hidden, setHidden] = useState<string | null>(null);
  const insets = useSafeAreaInsets();
  const [installBusy, setInstallBusy] = useState(false);
  const [installMessage, setInstallMessage] = useState('');
  const [installPermission, setInstallPermission] = useState(false);
  const installing = useRef(false);
  const download = useCallback(async (manifest: UpdateManifest) => {
    if (installing.current) return;
    if (!callNative?.canInstallApk) { await Linking.openURL(manifest.apkUrl); return; }
    installing.current = true; setInstallBusy(true); setInstallMessage('ডাউনলোড ও যাচাই হচ্ছে…');
    try {
      const result = await callNative.downloadAndInstallApk(manifest.apkUrl, manifest.sha256, manifest.sizeBytes, manifest.versionCode);
      setInstallPermission(result === 'permission_required');
      setInstallMessage(result === 'permission_required' ? 'ডাউনলোড হয়েছে। ইনস্টল করার অনুমতি দিন।' : 'ইনস্টল করতে ফোনের নির্দেশনা অনুসরণ করুন।');
    } catch { setInstallMessage('আপডেট ডাউনলোড বা যাচাই হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।'); }
    finally { installing.current = false; setInstallBusy(false); }
  }, []);
  const manifest = apk.kind === 'none' ? null : apk.manifest;
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => { if (s === 'active' && installPermission && manifest) void download(manifest); });
    return () => sub.remove();
  }, [installPermission, manifest, download]);
  const install = (m: UpdateManifest) => {
    if (installPermission && callNative) callNative.openSettings('install');
    else void download(m);
  };

  if (apk.kind === 'required') {
    return (
      <>
      <UpdatingOverlay visible={installBusy} />
      <Screen title="নতুন ভার্সন দরকার">
        <Card>
          <H2>অ্যাপ আপডেট করুন</H2>
          <P>এই ভার্সন আর চলবে না। নিচের বাটন থেকে নতুন ভার্সন ({apk.manifest.version}) ডাউনলোড করে ইনস্টল করুন। আপনার অ্যাকাউন্ট ও ওয়ালেট ব্যালান্স ঠিক থাকবে।</P>
          {apk.manifest.notes ? <P soft small>{apk.manifest.notes}</P> : null}
          <Button label={installPermission ? 'ইনস্টল করার অনুমতি দিন' : 'ডাউনলোড ও ইনস্টল করুন'} busy={installBusy} onPress={() => install(apk.manifest)} />
          {installMessage ? <P small>{installMessage}</P> : null}
        </Card>
      </Screen>
      </>
    );
  }

  const optionalKey = apk.kind === 'optional' ? `apk:${apk.manifest.versionCode}` : otaReady ? 'ota' : null;
  const show = optionalKey !== null && hidden !== optionalKey;

  return (
    <View style={{ flex: 1 }}>
      {children}
      <UpdatingOverlay visible={installBusy} />
      {show ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 12, right: 12, top: insets.top + 8 }}>
          <View accessibilityRole="alert" style={{
            backgroundColor: colors.deep, borderRadius: 16, padding: 14, gap: 10,
            shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 10, elevation: 6,
          }}>
            <Text style={{ color: colors.white, fontWeight: '800', fontSize: 15 }}>
              {apk.kind === 'optional' ? `নতুন ভার্সন ${apk.manifest.version} এসেছে` : 'ছোট একটি আপডেট তৈরি'}
            </Text>
            <Text style={{ color: colors.onDeep, fontSize: 13 }}>
              {apk.kind === 'optional'
                ? 'ডাউনলোড করে ইনস্টল করলে নতুন সুবিধা ও সমাধান পাবেন।'
                : 'অ্যাপ আবার চালু করলে আপডেট হবে। চলমান সেশন থাকলে সেশন শেষে চাপুন।'}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable accessibilityRole="button" onPress={() => {
                if (apk.kind === 'optional') install(apk.manifest);
                else void Updates.reloadAsync();
              }} disabled={installBusy} style={{ flex: 1, minHeight: 44, borderRadius: 12, backgroundColor: colors.mint, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: colors.deep, fontWeight: '800' }}>{apk.kind === 'optional' ? (installBusy ? 'ডাউনলোড হচ্ছে…' : installPermission ? 'ইনস্টল করার অনুমতি দিন' : 'ডাউনলোড') : 'এখনই চালু করুন'}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => setHidden(optionalKey)}
                style={{ minHeight: 44, paddingHorizontal: 16, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: colors.onDeep, fontWeight: '700' }}>পরে</Text>
              </Pressable>
            </View>
            {installMessage ? <Text style={{ color: colors.onDeep }}>{installMessage}</Text> : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** Unread admin messages for the signed-in user (live via realtime on their support thread). */
export function useSupportUnread(): number {
  const { supabase, profile } = useSignedIn();
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const { data } = await supabase.from('support_threads').select('user_unread').eq('user_id', profile.id).maybeSingle();
        const v = (data as { user_unread?: unknown } | null)?.user_unread;
        if (alive) setN(v === true ? 1 : Math.max(0, Number(v) || 0));
      } catch { /* keep last value */ }
    };
    void load();
    let ch: ReturnType<typeof supabase.channel> | null = null;
    try {
      ch = supabase.channel('support-unread-' + profile.id + '-' + Math.random().toString(36).slice(2))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'support_threads', filter: 'user_id=eq.' + profile.id }, () => { void load(); })
        .subscribe();
    } catch { ch = null; /* a badge must never crash the app */ }
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void load(); });
    return () => { alive = false; sub.remove(); try { if (ch) void supabase.removeChannel(ch); } catch { /* ignore */ } };
  }, [supabase, profile.id]);
  return n;
}

export function HomeSupportCard() {
  const nav = useNav();
  const { supabase } = useSignedIn();
  const unread = useSupportUnread();
  const [wa, setWa] = useState('');
  const [tg, setTg] = useState('');
  useEffect(() => {
    void (async () => {
      try {
        const { data } = await supabase.rpc('support_links_get');
        const d = data as { whatsapp?: { enabled?: boolean; number?: string }; telegram?: { enabled?: boolean; url?: string } } | null;
        setWa(d?.whatsapp?.enabled && d.whatsapp.number ? d.whatsapp.number : '');
        const u = d?.telegram?.enabled ? d.telegram.url ?? '' : '';
        setTg(/^https:\/\/t\.me\//.test(u) ? u : '');
      } catch { setWa(''); setTg(''); }
    })();
  }, [supabase]);
  const box = { flex: 1, minHeight: 56, paddingVertical: 10, alignItems: 'center' as const, justifyContent: 'center' as const, paddingHorizontal: 6, gap: 3 };
  const label = { color: colors.mint, fontWeight: '800' as const, fontSize: 12, textAlign: 'center' as const };
  const line = <View style={{ width: 1, backgroundColor: colors.border, marginVertical: 8 }} />;
  return (
    <View style={{ flexDirection: 'row', borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
      <Pressable accessibilityRole="button" onPress={() => nav.setTab('support')} style={[box, unread ? { borderWidth: 2, borderColor: '#F43F5E', borderRadius: 14 } : null]}>
        <View>
          <ChatIcon color={colors.mint} />
          {unread ? <View style={{ position: 'absolute', top: -6, right: -12, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: '#F43F5E', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '800' }}>{unread}</Text></View> : null}
        </View>
        <Text style={label}>{unread ? 'নতুন মেসেজ এসেছে' : 'হেল্পলাইন'}</Text>
        {unread ? null : <Text style={{ color: colors.textSoft, fontSize: 10, textAlign: 'center' as const }}>সমস্যা হলে মেসেজ করুন</Text>}
      </Pressable>
      {wa ? (
        <>
          {line}
          <Pressable accessibilityRole="button" onPress={() => void Linking.openURL('https://wa.me/' + wa)} style={box}>
            <Image source={{ uri: WHATSAPP_PNG }} style={{ width: 22, height: 22 }} accessibilityIgnoresInvertColors />
            <Text style={label}>হোয়াটসঅ্যাপ</Text>
          </Pressable>
        </>
      ) : null}
      {tg ? (
        <>
          {line}
          <Pressable accessibilityRole="button" onPress={() => void Linking.openURL(tg)} style={box}>
            <Image source={{ uri: TELEGRAM_PNG }} style={{ width: 22, height: 22 }} accessibilityIgnoresInvertColors />
            <Text style={label}>টেলিগ্রাম</Text>
          </Pressable>
        </>
      ) : null}
    </View>
  );
}

/** Website only (not iPhone/iPad): button between the update card and live chat that opens the matching Android app download. */
export function HomeDownloadButton({ role }: { role: AppRole }) {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined' || /iPhone|iPad|iPod/i.test(navigator.userAgent)) return null;
  return (
    <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(role === 'a' ? 'https://opurnota.app/get/guest' : 'https://opurnota.app/get/listener'); }}
      style={{ minHeight: 56, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
      <Text style={{ color: colors.mint, fontWeight: '800', fontSize: 14, textAlign: 'center' }}>অ্যাপ ডাউনলোড করতে এখানে চাপুন</Text>
    </Pressable>
  );
}
