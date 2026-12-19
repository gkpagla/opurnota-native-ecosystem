import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Linking } from 'react-native';

const key = 'opurnota.referral.pending.v1';
const Context = createContext({ code: '', clear: async () => {} });

/** Only a referral hint is persisted. The authenticated RPC validates attribution. */
export function ReferralLinkProvider({ role, children }: { role: 'a' | 'b'; children: ReactNode }) {
  const [code, setCode] = useState('');
  useEffect(() => {
    let active = true;
    let received = false;
    const link = (value: string) => {
      try {
        const url = new URL(value);
        if (url.protocol !== 'https:' || url.hostname !== 'opurnota.app' || url.port) return;
        const intended = url.searchParams.get('role');
        if (intended && intended !== role) return;
        const ref = (url.searchParams.get('ref') ?? '').toUpperCase();
        if (!/^[A-F0-9]{32}$/.test(ref)) return;
        received = true;
        if (active) setCode(ref);
        void AsyncStorage.setItem(key, JSON.stringify({ role, code: ref })).catch(() => {});
      } catch { /* Ignore unrelated links. */ }
    };
    void AsyncStorage.getItem(key).then(raw => {
      if (!raw || received || !active) return;
      try { const saved = JSON.parse(raw); if (saved.role === role && /^[A-F0-9]{32}$/.test(saved.code)) setCode(saved.code); } catch {}
    }).catch(() => {});
    void Linking.getInitialURL().then(url => { if (url) link(url); }).catch(() => {});
    const event = Linking.addEventListener('url', ({ url }) => link(url));
    return () => { active = false; event.remove(); };
  }, [role]);
  const clear = async () => { setCode(''); await AsyncStorage.removeItem(key).catch(() => {}); };
  return <Context.Provider value={{ code, clear }}>{children}</Context.Provider>;
}

export function useReferralLink() { return useContext(Context); }
