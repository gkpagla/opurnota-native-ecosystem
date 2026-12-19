import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, AppState } from 'react-native';
import { useSignedIn } from './auth';

type Offer = { mode: 'audio' | 'video' | 'both'; ends_at: string; server_now: string };
const FreeOffer = createContext<Offer | null>(null);

export function useGuestFreeOffer() {
  const offer = useContext(FreeOffer);
  return (media: 'audio' | 'video') => offer !== null && (offer.mode === media || offer.mode === 'both');
}

export function GuestFreeOfferProvider({ children }: { children: ReactNode }) {
  const { supabase, profile } = useSignedIn();
  const [offer, setOffer] = useState<Offer | null>(null);
  const shown = useRef(false);
  useEffect(() => {
    let alive = true;
    let request = 0;
    let firstCheck = true;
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
      if (firstCheck && AppState.currentState === 'active') {
        firstCheck = false;
        if (active && !shown.current) {
          shown.current = true;
          const mode = active.mode === 'both' ? 'অডিও ও ভিডিও কল' : active.mode === 'audio' ? 'অডিও কল' : 'ভিডিও কল';
          const until = new Intl.DateTimeFormat('bn-BD', {
            timeZone: 'Asia/Dhaka', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: true,
          }).format(new Date(active.ends_at));
          Alert.alert('আপনার জন্য ফ্রি কল!', until + ' পর্যন্ত অপূর্ণতায় ' + mode + ' সম্পূর্ণ ফ্রি। ব্যালান্সে টাকা না থাকলেও কল করতে পারবেন।', [{ text: 'বুঝেছি' }]);
        }
      }
    };
    void check();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void check(); });
    const poll = setInterval(() => { if (AppState.currentState === 'active') void check(); }, 30_000);
    return () => { alive = false; sub.remove(); clearInterval(poll); clearTimeout(expiry); };
  }, [supabase, profile.id]);
  return <FreeOffer.Provider value={offer}>{children}</FreeOffer.Provider>;
}
