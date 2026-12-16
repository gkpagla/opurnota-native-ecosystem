import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { callNative } from '@opurnota/call-native';

/** Set FLAG_SECURE before rendering sensitive content or RN dialogs, which inherit it.
 * Independent owners prevent closing a call from exposing an underlying chat. */
export function useCaptureProtection(owner: string, enabled = true) {
  const [protectedOwner, setProtectedOwner] = useState<string | null>(null);
  useEffect(() => {
    if (!callNative) return;
    let alive = true;
    const apply = () => { void callNative?.setCaptureBlocked(owner, enabled).then(() => { if (alive) setProtectedOwner(enabled ? owner : null); }).catch(() => undefined); };
    apply();
    const sub = AppState.addEventListener('change', s => { if (s === 'active') apply(); });
    return () => { alive = false; sub.remove(); void callNative?.setCaptureBlocked(owner, false).catch(() => undefined); };
  }, [owner, enabled]);
  return !callNative || !enabled || protectedOwner === owner;
}
