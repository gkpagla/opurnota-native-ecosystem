import { useCallback, useEffect, useRef } from 'react';
import { AppState, Linking } from 'react-native';
import { callNative } from '@opurnota/call-native';
import { useSignedIn } from '../auth';
import { useNav } from '../nav';
import { chatApi } from '../chat/api';
import { useChatOn } from '../chat/ChatScreens';

/** Runs after login/app lock. A notification id is only a hint: the existing authenticated
 * conversations RPC authorizes it before opening the thread. Cold and warm taps are handled. */
export function NotificationRouting() {
  const { supabase, role } = useSignedIn();
  const nav = useNav();
  const chatOn = useChatOn();
  const pending = useRef<ReturnType<NonNullable<typeof callNative>['takeNotificationTarget']>>(null);
  const busy = useRef(false);
  const initialLinkRead = useRef(false);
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
    const link = (value: string) => {
      try {
        const url = new URL(value);
        if (url.protocol !== 'https:' || url.hostname !== 'opurnota.app') return;
        if ((url.pathname.startsWith('/listener') || url.pathname.startsWith('/home/b')) && role !== 'b') return;
        if ((url.pathname.startsWith('/guest') || url.pathname.startsWith('/home/a')) && role !== 'a') return;
        const path = url.pathname.replace(/^\/(guest|listener)(?=\/|$)/, '') || '/';
        const conversation = /^\/chat\/([a-f0-9-]{36})\/?$/i.exec(path)?.[1];
        if (conversation) { pending.current = { type: 'chat_message', conversation_id: conversation }; void route(); }
        else if (path === '/history') nav.push({ name: 'history' });
        else if (path === '/wallet') nav.setTab('wallet');
        else if (path === '/profile') nav.setTab('profile');
        else if (path === '/messages' && chatOn) nav.push({ name: 'messages' });
        else nav.setTab('home');
      } catch { /* ignore malformed/untrusted links */ }
    };
    if (!initialLinkRead.current) {
      initialLinkRead.current = true;
      void Linking.getInitialURL().then(url => { if (url) link(url); }).catch(() => undefined);
    }
    const links = Linking.addEventListener('url', event => link(event.url));
    void route();
    const event = callNative?.onNotificationOpen(() => void route());
    const app = AppState.addEventListener('change', s => { if (s === 'active') void route(); });
    const retry = setInterval(() => { if (AppState.currentState === 'active' && pending.current) void route(); }, 5000);
    return () => { links.remove(); event?.remove(); app.remove(); clearInterval(retry); };
  }, [route, role, chatOn, nav.push, nav.setTab]);
  return null;
}
