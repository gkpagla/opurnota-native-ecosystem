import AsyncStorage from '@react-native-async-storage/async-storage';
import * as LocalAuthentication from 'expo-local-authentication';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Text, View } from 'react-native';
import { colors } from './theme';
import { Button, P } from './ui';

const KEY = 'opurnota.biometricLock';
const RELOCK_AFTER_MS = 30_000;

/** Device-only setting: ask for fingerprint/face/screen lock when the app opens. Nothing is sent to the server. */
export function useBiometricSetting() {
  const [enabled, setEnabled] = useState(false);
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    void AsyncStorage.getItem(KEY).then((v) => setEnabled(v === '1'));
    void Promise.all([LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync()])
      .then(([hw, enrolled]) => setAvailable(hw && enrolled)).catch(() => setAvailable(false));
  }, []);
  const set = useCallback(async (next: boolean) => {
    if (next) {
      const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'অ্যাপ লক চালু করতে যাচাই করুন' });
      if (!result.success) return false;
    }
    await AsyncStorage.setItem(KEY, next ? '1' : '0');
    setEnabled(next);
    return true;
  }, []);
  return { enabled, available, set };
}

/** Covers the signed-in app until the user passes the device lock, on start and after 30 s in the background. */
export function BiometricGate({ children, onSignOut }: { children: ReactNode; onSignOut: () => void }) {
  const [locked, setLocked] = useState<boolean | null>(null);
  const backgroundAt = useRef<number | null>(null);

  const unlock = useCallback(async () => {
    const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'অপূর্নতা খুলতে যাচাই করুন' });
    if (result.success) setLocked(false);
  }, []);

  useEffect(() => {
    void AsyncStorage.getItem(KEY).then((v) => {
      const on = v === '1';
      setLocked(on);
      if (on) void unlock();
    });
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') backgroundAt.current = Date.now();
      if (state === 'active' && backgroundAt.current !== null && Date.now() - backgroundAt.current > RELOCK_AFTER_MS) {
        backgroundAt.current = null;
        void AsyncStorage.getItem(KEY).then((v) => {
          if (v === '1') { setLocked(true); void unlock(); }
        });
      }
    });
    return () => sub.remove();
  }, [unlock]);

  if (locked === null) return null;
  if (!locked) return <>{children}</>;
  return (
    <View style={{ flex: 1, backgroundColor: colors.deep, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 }}>
      <Text style={{ color: colors.white, fontSize: 24, fontWeight: '800' }}>অপূর্নতা লক করা আছে</Text>
      <P light>আঙুলের ছাপ, ফেস বা স্ক্রিন লক দিয়ে খুলুন।</P>
      <Button label="খুলুন" onPress={() => void unlock()} style={{ alignSelf: 'stretch' }} />
      <Button label="বের হয়ে আবার লগইন করুন" variant="light" onPress={onSignOut} style={{ alignSelf: 'stretch' }} />
    </View>
  );
}
