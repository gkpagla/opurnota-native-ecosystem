import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Linking } from 'react-native';
import { parseReferPath } from './refer';

const key = 'opurnota.refer.pending.v2';
const Context = createContext({ code: '', clear: async () => {} });

/** Keeps the 6-digit code from an invite link (opurnota.app/r/<code>[/listener]) until it is linked to the new account. */
export function ReferralLinkProvider({ role, children }: { role: 'a' | 'b'; children: ReactNode }) {
  const [code, setCode] = useState('');
  useEffect(() => {
    let active = true;
    let received = false;
    const link = (value: string) => {
      try {
        const url = new URL(value);
        // The website itself (opurnota.app, or its test address) or an https link to opurnota.app opened in the APK.
        const here = typeof location !== 'undefined' ? location.hostname : '';
        const sameSite = Boolean(here) && url.hostname === here;
        if (!sameSite && (url.protocol !== 'https:' || url.hostname !== 'opurnota.app' || url.port)) return;
        const parsed = parseReferPath(url.pathname);
        if (!parsed || parsed.role !== role) return;
        received = true;
        if (active) setCode(parsed.code);
        void AsyncStorage.setItem(key, JSON.stringify({ role, code: parsed.code })).catch(() => {});
      } catch { /* Ignore unrelated links. */ }
    };
    void AsyncStorage.getItem(key).then(raw => {
      if (!raw || received || !active) return;
      try { const saved = JSON.parse(raw); if (saved.role === role && /^\d{6}$/.test(saved.code)) setCode(saved.code); } catch {}
    }).catch(() => {});
    void Linking.getInitialURL().then(url => { if (url) link(url); }).catch(() => {});
    const event = Linking.addEventListener('url', ({ url }) => link(url));
    return () => { active = false; event.remove(); };
  }, [role]);
  const clear = async () => { setCode(''); await AsyncStorage.removeItem(key).catch(() => {}); };
  return <Context.Provider value={{ code, clear }}>{children}</Context.Provider>;
}

export function useReferralLink() { return useContext(Context); }
