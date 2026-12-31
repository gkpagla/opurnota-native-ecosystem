import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, AppState } from 'react-native';
import { useSignedIn } from './auth';

type Popup = { enabled: boolean; title: string; body: string; revision: string };
type Offer = {
  id?: string;
  mode: 'audio' | 'video' | 'both';
  ends_at: string;
  server_now: string;
  daily_minutes_limit?: number | null;
  popup?: Popup | null;
};
const FreeOffer = createContext<Offer | null>(null);

export function useGuestFreeOffer() {
  const offer = useContext(FreeOffer);
  return (media: 'audio' | 'video') => offer !== null && (offer.mode === media || offer.mode === 'both');
}

export function GuestFreeOfferProvider({ children }: { children: ReactNode }) {
  const { supabase, profile } = useSignedIn();
  const [offer, setOffer] = useState<Offer | null>(null);
  const shown = useRef(new Set<string>());
  useEffect(() => {
    let alive = true;
    let request = 0;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      const seq = ++request;
      const { data, error } = await supabase.rpc('guest_active_free_offer');
      if (!alive || seq !== request || error) return;
      const current = data as Offer | null;
      const remaining = current ? Date.parse(current.ends_at) - Date.parse(current.server_now) : 0;
      const active = remaining > 0 ? current : null;
      setOffer(active);
      clearTimeout(expiry);
      if (active) expiry = setTimeout(() => setOffer(null), Math.min(remaining, 2147483647));
      if (active && active.popup?.enabled !== false && AppState.currentState === 'active') {
        const key = (active.id ?? active.ends_at) + ':' + (active.popup?.revision ?? 'default');
        if (shown.current.has(key)) return;
        shown.current.add(key);
        const mode = active.mode === 'both' ? 'অডিও ও ভিডিও সেশন' : active.mode === 'audio' ? 'অডিও সেশন' : 'ভিডিও সেশন';
        const until = new Intl.DateTimeFormat('bn-BD', {
          timeZone: 'Asia/Dhaka', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: true,
        }).format(new Date(active.ends_at));
        const limit = active.daily_minutes_limit;
        const quota = limit == null ? 'সম্পূর্ণ ফ্রি' : 'প্রতিদিন ' + limit.toLocaleString('bn-BD') + ' মিনিট পর্যন্ত ফ্রি';
        Alert.alert(
          active.popup?.title ?? 'আপনার জন্য ফ্রি সেশন!',
          active.popup?.body ?? until + ' পর্যন্ত অপূর্ণতায় ' + mode + ' ' + quota + '।',
          [{ text: 'বুঝেছি' }],
        );
      }
    };
    void check();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void check(); });
    const poll = setInterval(() => { if (AppState.currentState === 'active') void check(); }, 30_000);
    return () => { alive = false; sub.remove(); clearInterval(poll); clearTimeout(expiry); };
  }, [supabase, profile.id]);
  return <FreeOffer.Provider value={offer}>{children}</FreeOffer.Provider>;
}

export function ListenerAppPopup() {
  const { supabase, profile } = useSignedIn();
  useEffect(() => {
    let alive = true;
    let request = 0;
    const shown = new Set<string>();
    const check = async () => {
      const seq = ++request;
      const { data, error } = await supabase.rpc('listener_app_popup');
      if (!alive || seq !== request || error || AppState.currentState !== 'active') return;
      const popup = data as Popup | null;
      if (!popup?.enabled || shown.has(popup.revision)) return;
      shown.add(popup.revision);
      Alert.alert(popup.title, popup.body, [{ text: 'বুঝেছি' }]);
    };
    void check();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void check(); });
    const poll = setInterval(() => { if (AppState.currentState === 'active') void check(); }, 30_000);
    return () => { alive = false; sub.remove(); clearInterval(poll); };
  }, [supabase, profile.id]);
  return null;
}
