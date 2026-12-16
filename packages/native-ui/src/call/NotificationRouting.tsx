import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { callNative } from '@opurnota/call-native';
import { useSignedIn } from '../auth';
import { useNav } from '../nav';
import { chatApi } from '../chat/api';
import { useChatOn } from '../chat/ChatScreens';

/** Runs after login/app lock. A notification id is only a hint: the existing authenticated
 * conversations RPC authorizes it before opening the thread. Cold and warm taps are handled. */
export function NotificationRouting() {
  const { supabase } = useSignedIn();
  const nav = useNav();
  const chatOn = useChatOn();
  const pending = useRef<ReturnType<NonNullable<typeof callNative>['takeNotificationTarget']>>(null);
  const busy = useRef(false);
  const route = useCallback(async () => {
    const target = callNative?.takeNotificationTarget();
    if (target) pending.current = target;
    if (!pending.current || busy.current) return;
    const next = pending.current;
    if (next.type === 'chat_message' && !chatOn) return;
    busy.current = true;
    try {
      if (next.type === 'chat_message') {
        const rows = await chatApi.conversations(supabase);
        const row = rows.find(r => r.conversation_id === next.conversation_id);
        if (row) nav.push({ name: 'chat-thread', conversationId: row.conversation_id, otherId: row.other_id, nickname: row.other_nickname });
        else nav.push({ name: 'messages' });
      } else if (next.type === 'missed_session') nav.push({ name: 'history' });
      else nav.setTab('home'); // CallProvider/CallOverlay loads the authenticated current offer.
      if (pending.current === next) pending.current = null;
    } catch { /* retain target for next foreground/network retry */ }
    finally { busy.current = false; }
  }, [supabase, nav.push, nav.setTab, chatOn]);
  useEffect(() => {
    void route();
    const event = callNative?.onNotificationOpen(() => void route());
    const app = AppState.addEventListener('change', s => { if (s === 'active') void route(); });
    const retry = setInterval(() => { if (AppState.currentState === 'active' && pending.current) void route(); }, 5000);
    return () => { event?.remove(); app.remove(); clearInterval(retry); };
  }, [route]);
  return null;
}
