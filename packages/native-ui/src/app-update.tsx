import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Linking, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  readUpdateManifest, updateManifestPath, updateStatus,
  type ReleaseApp, type ReleaseChannel, type UpdateStatus,
} from '@opurnota/shared-core';
import type { AppRole } from './config';
import { colors } from './theme';
import { Button, Card, H2, P, Screen } from './ui';

declare const process: { env: Record<string, string | undefined> };

/** Check the APK manifest at most this often while the app stays open. */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

interface ReleaseInfo { app: ReleaseApp; channel: ReleaseChannel; manifestUrl: string }

/**
 * Where this build looks for a newer APK. Both values are inlined at build time by the release
 * workflow. Development builds (no channel or no base URL) never check.
 */
function releaseInfo(role: AppRole): ReleaseInfo | null {
  const channel = process.env.EXPO_PUBLIC_RELEASE_CHANNEL;
  const base = (process.env.EXPO_PUBLIC_DOWNLOAD_BASE_URL ?? '').replace(/\/+$/, '');
  if ((channel !== 'beta' && channel !== 'production') || !/^https:\/\//.test(base)) return null;
  const app: ReleaseApp = role === 'a' ? 'guest' : 'listener';
  return { app, channel, manifestUrl: `${base}/${updateManifestPath(app, channel)}` };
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
    const info = releaseInfo(role);
    if (info) {
      try {
        const res = await fetch(info.manifestUrl, { headers: { 'cache-control': 'no-cache' } });
        if (res.ok) setApk(updateStatus(installedVersionCode(), readUpdateManifest(await res.json(), info)));
      } catch {
        // Offline or the file is missing: try again next time. Never block the app for this.
      }
    }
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

/**
 * Wraps the whole app. A required APK update replaces every screen with a download page;
 * an optional APK update or a downloaded OTA update shows a small dismissible card.
 */
export function AppUpdateGate({ role, children }: { role: AppRole; children: ReactNode }) {
  const { apk, otaReady } = useAppUpdates(role);
  const [hidden, setHidden] = useState<string | null>(null);
  const insets = useSafeAreaInsets();

  if (apk.kind === 'required') {
    return (
      <Screen title="নতুন ভার্সন দরকার">
        <Card>
          <H2>অ্যাপ আপডেট করুন</H2>
          <P>এই ভার্সন আর চলবে না। নিচের বাটন থেকে নতুন ভার্সন ({apk.manifest.version}) ডাউনলোড করে ইনস্টল করুন। আপনার অ্যাকাউন্ট ও ওয়ালেট ব্যালান্স ঠিক থাকবে।</P>
          {apk.manifest.notes ? <P soft small>{apk.manifest.notes}</P> : null}
          <Button label="নতুন ভার্সন ডাউনলোড" onPress={() => void Linking.openURL(apk.manifest.apkUrl)} />
        </Card>
      </Screen>
    );
  }

  const optionalKey = apk.kind === 'optional' ? `apk:${apk.manifest.versionCode}` : otaReady ? 'ota' : null;
  const show = optionalKey !== null && hidden !== optionalKey;

  return (
    <View style={{ flex: 1 }}>
      {children}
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
                if (apk.kind === 'optional') void Linking.openURL(apk.manifest.apkUrl);
                else void Updates.reloadAsync();
              }} style={{ flex: 1, minHeight: 44, borderRadius: 12, backgroundColor: colors.mint, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: colors.deep, fontWeight: '800' }}>{apk.kind === 'optional' ? 'ডাউনলোড' : 'এখনই চালু করুন'}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => setHidden(optionalKey)}
                style={{ minHeight: 44, paddingHorizontal: 16, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: colors.onDeep, fontWeight: '700' }}>পরে</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}
