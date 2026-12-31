import { ListState } from '../ListState';
import { useCaptureProtection } from '../call/screen-protection';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { checkChatMessage, countWords } from '@opurnota/shared-core';
import { useSignedIn } from '../auth';
import { count, formatDateTime, formatTime, taka } from '../format';
import { useNav } from '../nav';
import { randomId } from '../supabase';
import { colors } from '../theme';
import { Banner, Button, Card, Chip, ChipRow, H2, P, Screen, SectionTitle } from '../ui';
import { useV3 } from '../v3';
import { useCall } from '../call/CallProvider';
import { CHAT_REPORT_CATEGORIES, chatApi, chatErrorText, type ChatMessage, type ChatStatus, type ContactRow, type ConversationRow } from './api';

/** useCall without throwing when the screen is used outside CallProvider. */
function useCallOptional() {
  try { return useCall(); } catch { return null; }
}

/** Paid chat shows only on sandbox/staging builds and only when the server turns chat.paid_messages on. */
export function useChatOn() {
  const v3 = useV3();
  return v3.flag('chat.paid_messages');
}

/** Runs `fn` now, then every `ms` while the app is in the foreground, and again when the app comes back. Stops when minimised or unmounted. */
function usePoll(fn: () => void | Promise<unknown>, ms: number, on = true) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const run = () => { try { void Promise.resolve(ref.current()).catch(() => undefined); } catch { /* ignore */ } };
    const start = () => { if (!timer) timer = setInterval(run, ms); };
    const stop = () => { if (timer) { clearInterval(timer); timer = undefined; } };
    if (AppState.currentState === 'active') { run(); start(); }
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') { run(); start(); } else stop(); });
    return () => { stop(); sub.remove(); };
  }, [on, ms]);
}

/** Same request asked twice at once shares one network call. */
const inflight = new WeakMap<object, Map<string, Promise<unknown>>>();
function shared<T>(client: object, key: string, make: () => Promise<T>): Promise<T> {
  let m = inflight.get(client);
  if (!m) { m = new Map(); inflight.set(client, m); }
  const hit = m.get(key) as Promise<T> | undefined;
  if (hit) return hit;
  const p = make().finally(() => { m!.delete(key); });
  m.set(key, p);
  return p;
}

/** Run `fn`; if it throws, try again a few times (3 s apart). A single failed read must not hide the chat header icons for the whole visit. */
async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 1; ; i += 1) {
    try { return await fn(); } catch (e) { if (i >= tries) throw e; await new Promise((r) => setTimeout(r, 3000)); }
  }
}

/** poll = seconds between checks (0 = no timer: loads once and when reload() is called). */
function useChatStatus(on = true, pollMs = 0) {
  const { supabase } = useSignedIn();
  const [status, setStatus] = useState<ChatStatus | null>(null);
  const reload = useCallback(async () => {
    try { setStatus(await withRetry(() => shared(supabase, 'status', () => chatApi.status(supabase)))); } catch { /* keep last */ }
  }, [supabase]);
  usePoll(reload, pollMs || 3_600_000, on && pollMs > 0);
  useEffect(() => { if (on && pollMs === 0) void reload(); }, [on, pollMs, reload]);
  return { status, reload };
}

/** "প্রতি মেসেজ ৳১" for a Guest, "আজ ফ্রি বাকি ৭/১০" for a Listener. */
export function priceLine(s: ChatStatus): string {
  if (s.role === 'a') return `প্রতি মেসেজ ${taka(s.guestPricePaisa)}`;
  if (s.freeLeft > 0) return `আজ ফ্রি বাকি ${count(s.freeLeft)}/${count(s.listenerFreePerDay)}`;
  if ((s.giftLeft ?? 0) > 0) return `উপহারের এসএমএস বাকি ${count(s.giftLeft ?? 0)}`;
  return `আজকের ফ্রি শেষ · প্রতি মেসেজ ${taka(s.listenerPricePaisa)}`;
}

function suspendedText(until: string) {
  return `নম্বর/লিংক শেয়ার করার কারণে ${formatDateTime(until)} পর্যন্ত চ্যাট বন্ধ। ভুল মনে হলে সাপোর্টে লিখুন।`;
}

// Home pieces (the home redesign places these two) -------------------------------------------------

/** Small home card: unread messages and chat requests. Hidden when chat is off. */
export function ChatHomeCard() {
  const on = useChatOn();
  const nav = useNav();
  const { status } = useChatStatus(on, 30_000);
  if (!on || !status) return null;
  const busy = status.unread > 0 || status.requests > 0;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="বার্তা খুলুন" onPress={() => { nav.setTab('home'); nav.push({ name: 'messages' }); }}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, padding: 14, backgroundColor: colors.card,
        borderWidth: 1, borderColor: busy ? colors.mint : colors.border, opacity: pressed ? 0.85 : 1 })}>
      <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: colors.tealSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: colors.brandDark, fontSize: 18, fontWeight: '800' }}>✉</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>
          {status.unread > 0 ? `${count(status.unread)}টি নতুন মেসেজ` : "বার্তা"}
        </Text>
        <Text style={{ color: colors.textSoft, fontSize: 12 }}>
          {status.requests > 0 ? `${count(status.requests)}টি চ্যাট অনুরোধ অপেক্ষায়` : priceLine(status)}
        </Text>
      </View>
      <Text style={{ color: colors.brandDark, fontSize: 20 }}>›</Text>
    </Pressable>
  );
}

/** "বার্তা পাঠান" = send a chat request to this person, then open Messages. Hidden when chat is off. */
export function KnockButton({ userId, onDone, compact = false }: { userId: string; onDone?: () => void; compact?: boolean }) {
  const on = useChatOn();
  const nav = useNav();
  const { supabase } = useSignedIn();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!on) return null;
  async function knock() {
    setBusy(true); setError('');
    try {
      const conversationId = await chatApi.knock(supabase, userId);
      const row = (await chatApi.conversations(supabase)).find((c) => c.conversation_id === conversationId);
      onDone?.();
      nav.setTab('home');
      nav.push({ name: 'chat-thread', conversationId, otherId: userId, nickname: row?.other_nickname ?? 'চ্যাট' });
    } catch (e) { setError(chatErrorText(e)); } finally { setBusy(false); }
  }
  return (
    <View style={{ gap: 6 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="বার্তা পাঠান" disabled={busy} onPress={() => void knock()}
        style={({ pressed }) => ({ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
          borderRadius: compact ? 16 : 999, borderWidth: compact ? 1.5 : 0, borderColor: 'rgba(45,212,191,0.55)',
          backgroundColor: compact ? 'rgba(45,212,191,0.10)' : '#0E8679', paddingVertical: compact ? 9 : 14, paddingHorizontal: compact ? 8 : 16,
          minHeight: compact ? 40 : 50, opacity: busy ? 0.6 : pressed ? 0.85 : 1 })}>
        <Text style={{ color: compact ? colors.mint : '#FFFFFF', fontSize: compact ? 14 : 16 }}>💬</Text>
        <Text numberOfLines={1} style={{ color: compact ? colors.mint : '#FFFFFF', fontWeight: '800', fontSize: compact ? 13.5 : 15, flexShrink: 1 }}>{compact ? 'বার্তা' : busy ? 'খুলছে…' : 'বার্তা পাঠান'}</Text>
      </Pressable>
      {error ? <Banner text={error} /> : null}
    </View>
  );
}

// Messages page --------------------------------------------------------------------------------------

export function MessagesScreen() {
  const captureReady = useCaptureProtection('chat-list');
  const { supabase, profile, role } = useSignedIn();
  const nav = useNav();
  const [rows, setRows] = useState<ConversationRow[]>([]);
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const { status, reload: reloadStatus } = useChatStatus();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    try {
      const [list, people] = await Promise.all([shared(supabase, 'conversations', () => chatApi.conversations(supabase)), shared(supabase, 'contacts', () => chatApi.contacts(supabase))]);
      setRows(list); setContacts(people); setError('');
    } catch (e) { setError(chatErrorText(e)); }
    setLoading(false);
    void reloadStatus();
  }, [supabase, reloadStatus]);

  usePoll(load, 30_000);
  useEffect(() => {
    const channel = supabase.channel('chat-list-' + profile.id)
      .on('postgres_changes', { event: '*', schema: 'chat', table: 'conversations' }, () => void load())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [supabase, profile.id, load]);

  const chats = rows.filter((r) => r.status !== 'declined');
  const knockable = contacts.filter((c) => c.status !== 'active' && c.status !== 'requested');

  async function act(id: string, fn: () => Promise<unknown>) {
    setBusyId(id); setError('');
    try { await fn(); await load(); } catch (e) { setError(chatErrorText(e)); } finally { setBusyId(''); }
  }
  const open = (r: ConversationRow) => nav.push({ name: 'chat-thread', conversationId: r.conversation_id, otherId: r.other_id, nickname: r.other_nickname });

  if (!captureReady) return null;
  return (
    <Screen title="বার্তা" subtitle={status ? priceLine(status) : undefined}
      onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} refreshing={refreshing}>
      {status?.suspendedUntil ? <Banner text={suspendedText(status.suspendedUntil)} /> : null}
      <Card>
        <P small>{role === 'a'
          ? `প্রতি মেসেজে ${status ? taka(status.guestPricePaisa) : '৳১'} কাটা হয়, মেসেজ সেভ হলে তবেই। সর্বোচ্চ ১২০ শব্দ।`
          : `প্রতিদিন ${count(status?.listenerFreePerDay ?? 10)}টি মেসেজ ফ্রি, তারপর প্রতি মেসেজ ${status ? taka(status.listenerPricePaisa) : '৳১'}। রাত ১২টায় (ঢাকা) আবার ফ্রি শুরু।`}</P>
        <P small soft>চ্যাটে কোনো সংখ্যা/নম্বর, ইমেইল, লিংক বা WhatsApp/Telegram এর নাম লেখা যাবে না। প্রথমবার সতর্কতা, তারপর ৭ দিন চ্যাট বন্ধ।</P>
      </Card>
      {error ? <ListState state="error" title={error} onRetry={() => { setLoading(true); void load(); }} /> : null}
      {loading ? <ListState state="loading" title="মেসেজ লোড হচ্ছে…" /> : null}

      <>
          {!loading && chats.length === 0 ? <ListState state="empty" title="এখনও কোনো চ্যাট নেই" detail="নিচের তালিকা থেকে কাউকে বার্তা পাঠান।" /> : null}
          {chats.map((r) => (
            <Pressable key={r.conversation_id} accessibilityRole="button" accessibilityLabel={'চ্যাট খুলুন: ' + r.other_nickname} onPress={() => open(r)}
              style={({ pressed }) => ({ flexDirection: 'row', gap: 12, alignItems: 'center', borderRadius: 20, padding: 14, backgroundColor: colors.card, borderWidth: 1, borderColor: r.unread > 0 ? '#0E8679' : colors.border, opacity: pressed ? 0.85 : 1 })}>
              <Initial name={r.other_nickname} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: colors.text, fontWeight: '800' }}>{r.other_nickname}</Text>
                <Text style={{ color: colors.textSoft, fontSize: 12 }}>
                  {r.message_blocked_by_me ? 'চ্যাট ব্লক করা' : r.status === 'closed' ? 'চ্যাট শেষ' : r.last_preview ?? 'চ্যাট শুরু করুন'}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                {r.last_message_at ? <Text style={{ color: colors.muted, fontSize: 11 }}>{formatTime(r.last_message_at)}</Text> : null}
                {r.unread > 0 ? (
                  <View style={{ minWidth: 22, borderRadius: 11, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: '#F97316', alignItems: 'center' }}>
                    <Text style={{ color: colors.white, fontSize: 11, fontWeight: '800' }}>{count(r.unread)}</Text>
                  </View>
                ) : null}
              </View>
            </Pressable>
          ))}
          <SectionTitle>{role === 'a' ? 'অনলাইন শ্রোতাকে বার্তা পাঠান' : 'আগের অতিথিকে বার্তা পাঠান'}</SectionTitle>
          {knockable.length === 0 ? <P soft small>{role === 'a' ? 'এখন কোনো শ্রোতা অনলাইনে নেই।' : 'আগে কথা হয়েছে এমন কোনো অতিথি নেই।'}</P> : null}
          {knockable.map((c) => (
            <View key={c.user_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
              <Initial name={c.nickname} online={c.online} />
              <Text style={{ flex: 1, color: colors.text, fontWeight: '700' }}>{c.nickname}</Text>
              <Button label="বার্তা পাঠান" busy={busyId === c.user_id} disabled={Boolean(status?.suspendedUntil)}
                onPress={() => void act(c.user_id, async () => {
                  const id = await chatApi.knock(supabase, c.user_id);
                  nav.push({ name: 'chat-thread', conversationId: id, otherId: c.user_id, nickname: c.nickname });
                })} />
            </View>
          ))}
      </>
    </Screen>
  );
}

function Initial({ name, online = false }: { name: string; online?: boolean }) {
  return (
    <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: '#D5ECE8', alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: colors.brandDark, fontWeight: '800', fontSize: 17 }}>{name.charAt(0) || 'অ'}</Text>
      {online ? <View style={{ position: 'absolute', right: 0, bottom: 0, width: 12, height: 12, borderRadius: 6, backgroundColor: colors.mint, borderWidth: 2, borderColor: colors.card }} /> : null}
    </View>
  );
}

// One chat ---------------------------------------------------------------------------------------

type Pending = { id: string; body: string; state: 'sending' | 'failed' };

export function ChatThreadScreen({ conversationId, otherId, nickname }: { conversationId: string; otherId: string; nickname: string }) {
  const captureReady = useCaptureProtection('chat-thread');
  const { supabase, profile, role } = useSignedIn();
  const nav = useNav();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [conv, setConv] = useState<ConversationRow | null>(null);
  const { status, reload: reloadStatus } = useChatStatus();
  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState<{ text: string; tone: 'error' | 'info' } | null>(null);
  const [menu, setMenu] = useState(false);
  const [giftOpen, setGiftOpen] = useState(false);
  const [tried, setTried] = useState(false);
  const call = useCallOptional();
  const [reportFor, setReportFor] = useState<ChatMessage | null | undefined>(undefined);
  const scroller = useRef<ScrollViewInstance>(null);

  const loadConv = useCallback(async () => {
    try { setConv((await withRetry(() => chatApi.conversations(supabase))).find((r) => r.conversation_id === conversationId) ?? null); } catch { /* keep */ }
  }, [supabase, conversationId]);

  const load = useCallback(async () => {
    try {
      const list = await chatApi.messages(supabase, conversationId);
      setMessages((cur) => merge(cur, list));
      void chatApi.markRead(supabase, conversationId);
    } catch (e) { setNotice({ text: chatErrorText(e), tone: 'error' }); }
  }, [supabase, conversationId]);

  useEffect(() => {
    void load(); void loadConv();
    const channel = supabase.channel('chat-' + conversationId)
      .on('postgres_changes', { event: 'INSERT', schema: 'chat', table: 'messages', filter: 'conversation_id=eq.' + conversationId }, (payload) => {
        const m = payload.new as ChatMessage;
        setMessages((cur) => merge(cur, [m]));
        if (m.sender_id !== profile.id) void chatApi.markRead(supabase, conversationId);
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'chat', table: 'conversations', filter: 'id=eq.' + conversationId }, () => void loadConv())
      .subscribe((state) => { if (state === 'SUBSCRIBED') void load(); });
    return () => { void supabase.removeChannel(channel); };
  }, [supabase, conversationId, profile.id, load, loadConv]);

  const words = countWords(draft);
  const maxWords = status?.maxWords ?? 120;
  const check = draft.trim() ? checkChatMessage(draft, { maxWords, maxChars: 1000 }) : null;
  const active = conv?.status === 'active';
  const suspended = Boolean(status?.suspendedUntil);
  const blockedByMe = Boolean(conv?.message_blocked_by_me);
  const cost = status ? (role === 'a' ? taka(status.guestPricePaisa) : status.freeLeft > 0 || (status.giftLeft ?? 0) > 0 ? 'ফ্রি' : taka(status.listenerPricePaisa)) : '';

  async function send(retry?: Pending) {
    const body = retry ? retry.body : draft.trim();
    const c = checkChatMessage(body, { maxWords, maxChars: 1000 });
    if (!c.ok) {
      setNotice({ tone: 'error', text: c.reason === 'contact' ? 'চ্যাটে কোনো সংখ্যা/নম্বর, ইমেইল, লিংক বা বাইরের অ্যাপের নাম পাঠানো যাবে না। পাঠালে সতর্কতা, তারপর ৭ দিন চ্যাট বন্ধ হবে।'
        : c.reason === 'too_long' ? `মেসেজ সর্বোচ্চ ${count(maxWords)} শব্দের হতে পারে।` : 'খালি মেসেজ পাঠানো যায় না।' });
      return;
    }
    // The same id is reused on retry, so the server never charges twice.
    const item: Pending = retry ? { ...retry, state: 'sending' } : { id: randomId(), body: c.body, state: 'sending' };
    setPending((p) => [...p.filter((x) => x.id !== item.id), item]);
    if (!retry) setDraft('');
    setNotice(null);
    try {
      const r = await chatApi.send(supabase, conversationId, item.id, item.body);
      setPending((p) => p.filter((x) => x.id !== item.id));
      if (r.ok) {
        setMessages((cur) => merge(cur, [{ id: r.id, sender_id: profile.id, body: item.body, created_at: r.createdAt }]));
      } else if (r.error === 'low_balance') {
        setDraft(item.body);
        setNotice({ tone: 'error', text: `ব্যালেন্স কম। এই মেসেজের জন্য ${taka(r.needPaisa ?? 100)} লাগবে। টাকা যোগ করুন।` });
      } else if (r.error === 'contact_warning') {
        setNotice({ tone: 'error', text: "সতর্কতা: চ্যাটে সংখ্যা/নম্বর, ইমেইল, লিংক বা বাইরের অ্যাপ শেয়ার করা নিষেধ। আবার করলে ৭ দিন চ্যাট বন্ধ হবে। বার্তাটি পাঠানো হয়নি, টাকাও কাটা হয়নি।" });
      } else {
        setNotice({ tone: 'error', text: suspendedText(r.suspendedUntil ?? new Date().toISOString()) });
      }
      void reloadStatus();
    } catch (e) {
      const text = chatErrorText(e);
      // Network problem: keep it as "failed" with a retry button (same id). Server refusal: give the text back.
      if (text.startsWith('কাজটি হয়নি')) setPending((p) => p.map((x) => x.id === item.id ? { ...x, state: 'failed' } : x));
      else { setPending((p) => p.filter((x) => x.id !== item.id)); setDraft(item.body); setNotice({ tone: 'error', text }); }
    }
  }

  async function toggleBlock() {
    setMenu(false);
    try { await chatApi.setMessageBlock(supabase, otherId, !blockedByMe); await loadConv(); setNotice({ tone: 'info', text: blockedByMe ? 'চ্যাট ব্লক তুলে নেওয়া হয়েছে।' : 'চ্যাট ব্লক করা হয়েছে। অডিও/ভিডিও সেশন আগের মতো থাকবে।' }); }
    catch (e) { setNotice({ tone: 'error', text: chatErrorText(e) }); }
  }
  async function closeChat() {
    setMenu(false);
    try { await chatApi.close(supabase, conversationId); await loadConv(); } catch (e) { setNotice({ tone: 'error', text: chatErrorText(e) }); }
  }

  const callIcons = role === 'a' && active && call ? (['audio', 'video'] as const).map((media) => {
    const on = media === 'audio' ? status?.callAudioOn : status?.callVideoOn;
    const rate = call.rates[media];
    if (!on || !rate) return null;
    const label = media === 'audio' ? 'অডিও সেশন' : 'ভিডিও সেশন';
    return (
      <Pressable key={media} accessibilityRole="button" accessibilityLabel={`${nickname} কে ${label}`} hitSlop={6} disabled={call.state.busy}
        onPress={() => Alert.alert(label, `নিয়মিত ফি ${taka(rate)}/মিনিট। শ্রোতা অনলাইনে না থাকলে সেশন শুরু হবে না।`, [
          { text: 'বাতিল', style: 'cancel' },
          { text: 'সেশন শুরু করুন', onPress: () => { setTried(true); setNotice(null); void call.startCall(media, otherId); } },
        ])}
        style={{ minWidth: 46, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.tealSoft, opacity: call.state.busy ? 0.4 : 1 }}>
        <Text style={{ fontSize: 17 }}>{media === 'audio' ? '📞' : '🎥'}</Text>
        <Text style={{ fontSize: 9, color: colors.brandDark, fontWeight: '700' }}>{taka(rate)}/মি.</Text>
      </Pressable>
    );
  }) : null;
  const callMsg = tried && call && !call.state.busy && !call.state.media ? call.state.status : '';
  async function sendGift(n: number) {
    setGiftOpen(false);
    try {
      const r = await chatApi.gift(supabase, conversationId, randomId(), n);
      if (r.ok) { setNotice({ tone: 'info', text: `${count(n)}টি এসএমএস উপহার পাঠানো হয়েছে।` }); await load(); }
      else setNotice({ tone: 'error', text: `ব্যালেন্স কম। এর জন্য ${taka(r.needPaisa)} লাগবে। টাকা যোগ করুন।` });
      void reloadStatus();
    } catch (e) { setNotice({ tone: 'error', text: chatErrorText(e) }); }
  }

  const body = (
    <Screen fill title={nickname} subtitle={status ? priceLine(status) : undefined} onBack={() => nav.back()}
      right={<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {callIcons}
        <Pressable accessibilityRole="button" accessibilityLabel="আরও অপশন" onPress={() => setMenu(true)} hitSlop={10}
        style={{ width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.tealSoft }}>
        <Text style={{ color: colors.brandDark, fontSize: 20, fontWeight: '800' }}>⋯</Text>
      </Pressable>
      </View>}>
      <View style={{ flex: 1, gap: 8 }}>
        <ScrollView ref={scroller} style={{ flex: 1 }} contentContainerStyle={{ gap: 8, padding: 4 }} keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}>
          {messages.length === 0 && pending.length === 0 ? <P soft small>প্রথম বার্তা পাঠান। সম্মানজনক কথা বলুন।</P> : null}
          {messages.map((m) => {
            const mine = m.sender_id === profile.id;
            return (
              <Pressable key={m.id} onLongPress={mine ? undefined : () => setReportFor(m)} style={{ alignItems: mine ? 'flex-end' : 'flex-start' }}>
                <Bubble mine={mine} body={m.body} meta={formatTime(m.created_at)} />
              </Pressable>
            );
          })}
          {pending.map((p) => (
            <Pressable key={p.id} onPress={p.state === 'failed' ? () => void send(p) : undefined} style={{ alignItems: 'flex-end' }}>
              <Bubble mine body={p.body} meta={p.state === 'sending' ? 'পাঠানো হচ্ছে…' : 'পাঠানো যায়নি · আবার চেষ্টা করতে চাপুন'} faded />
            </Pressable>
          ))}
        </ScrollView>
        {notice ? <Banner tone={notice.tone} text={notice.text} /> : callMsg ? <Banner tone="error" text={callMsg} /> : null}
        {notice?.text.startsWith('ব্যালেন্স কম') ? <Button variant="outline" label="টাকা যোগ করুন" onPress={() => nav.setTab('wallet')} /> : null}
        {suspended && status?.suspendedUntil ? <Banner text={suspendedText(status.suspendedUntil)} />
          : blockedByMe ? <P soft small>আপনি চ্যাট ব্লক করেছেন। অপশন (⋯) থেকে তুলে নিতে পারেন।</P>
          : conv && !active ? <P soft small>{conv.status === 'requested' ? 'অনুরোধ গ্রহণের অপেক্ষায়…' : "চ্যাটটি শেষ হয়েছে। বার্তা পেজ থেকে আবার বার্তা পাঠান।"}</P>
          : (
            <View style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {role === 'a' && status?.giftOn && status.giftPacks?.length ? (
                  <Pressable accessibilityRole="button" accessibilityLabel="এসএমএস উপহার দিন" onPress={() => setGiftOpen(true)}
                    style={{ width: 48, height: 48, alignSelf: 'flex-end', borderRadius: 24, backgroundColor: colors.tealSoft, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ fontSize: 20 }}>🎁</Text>
                  </Pressable>
                ) : null}
                <TextInput accessibilityLabel="বার্তা" value={draft} onChangeText={setDraft} multiline maxLength={1000} placeholder="বার্তা লিখুন"
                  placeholderTextColor={colors.muted}
                  style={{ flex: 1, minHeight: 46, maxHeight: 120, borderWidth: 1.5, borderColor: check && !check.ok ? colors.red : '#0E8679', borderRadius: 24, paddingHorizontal: 16, backgroundColor: colors.input, color: colors.text }} />
                <Pressable accessibilityRole="button" accessibilityLabel="বার্তা পাঠান" onPress={() => void send()} disabled={!draft.trim() || !active}
                  style={{ width: 48, height: 48, alignSelf: 'flex-end', borderRadius: 24, backgroundColor: '#F97316', alignItems: 'center', justifyContent: 'center', opacity: !draft.trim() || !active ? 0.4 : 1 }}>
                  <Text style={{ color: colors.white, fontWeight: '800', fontSize: 20 }}>➤</Text>
                </Pressable>
              </View>
              <Text style={{ color: words > maxWords ? colors.red : colors.muted, fontSize: 11 }}>
                {`${cost ? `এই মেসেজ: ${cost} · ` : ''}${count(words)}/${count(maxWords)} শব্দ`}
              </Text>
            </View>
          )}
      </View>

      <Modal visible={menu} transparent animationType="fade" onRequestClose={() => setMenu(false)}>
        <Pressable style={{ flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end' }} onPress={() => setMenu(false)}>
          <SheetBody>
            <H2>{nickname}</H2>
            <Button variant="outline" label="রিপোর্ট করুন" onPress={() => { setMenu(false); setReportFor(null); }} />
            <Button variant="outline" label={blockedByMe ? 'চ্যাট ব্লক তুলে নিন' : 'চ্যাট ব্লক করুন'} onPress={() => void toggleBlock()} />
            <P soft small>চ্যাট ব্লক করলে সে আপনাকে বার্তা পাঠাতে পারবে না, চ্যাটে আপনাকে অনলাইনেও দেখবে না। অডিও/ভিডিও সেশন আলাদা, সেগুলো বন্ধ হবে না।</P>
            {active ? <Button variant="ghost" label="চ্যাট শেষ করুন" onPress={() => void closeChat()} /> : null}
          </SheetBody>
        </Pressable>
      </Modal>

      <Modal visible={giftOpen} transparent animationType="fade" onRequestClose={() => setGiftOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end' }} onPress={() => setGiftOpen(false)}>
          <SheetBody>
            <H2>🎁 এসএমএস উপহার</H2>
            <P soft small>{`${nickname} এই এসএমএস যে কারো সাথে চ্যাটে ব্যবহার করতে পারবেন। প্রতি এসএমএস ${status ? taka(status.guestPricePaisa) : ''}, ব্যালেন্স থেকে কাটা হবে।`}</P>
            {(status?.giftPacks ?? []).map((n) => (
              <Button key={n} variant="outline" label={`${count(n)}টি এসএমএস · ${taka(n * (status?.guestPricePaisa ?? 100))}`}
                onPress={() => Alert.alert('উপহার নিশ্চিত করুন', `${count(n)}টি এসএমএস · ${taka(n * (status?.guestPricePaisa ?? 100))}`, [
                  { text: 'বাতিল', style: 'cancel' }, { text: 'নিশ্চিত', onPress: () => void sendGift(n) }])} />
            ))}
          </SheetBody>
        </Pressable>
      </Modal>

      <ReportSheet visible={reportFor !== undefined} message={reportFor ?? null} conversationId={conversationId} otherId={otherId} nickname={nickname}
        onClose={(text) => { setReportFor(undefined); if (text) setNotice({ tone: 'info', text }); }} />
    </Screen>
  );
  if (!captureReady) return null;
  return Platform.OS === 'ios' ? <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">{body}</KeyboardAvoidingView> : body;
}

function merge(cur: ChatMessage[], incoming: ChatMessage[]) {
  const map = new Map(cur.map((m) => [m.id, m]));
  for (const m of incoming) map.set(m.id, m);
  return [...map.values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)).slice(-300);
}

function Bubble({ mine, body, meta, faded = false }: { mine: boolean; body: string; meta: string; faded?: boolean }) {
  return (
    <View style={{ maxWidth: '82%', borderRadius: 20, borderBottomRightRadius: mine ? 6 : 20, borderBottomLeftRadius: mine ? 20 : 6,
      paddingHorizontal: 14, paddingVertical: 9, opacity: faded ? 0.7 : 1,
      backgroundColor: mine ? '#0E8679' : colors.card, borderWidth: mine ? 0 : 1, borderColor: colors.border }}>
      <Text style={{ color: mine ? colors.white : colors.text, fontSize: 15 }}>{body}</Text>
      <Text style={{ color: mine ? '#CCFBF1' : colors.muted, fontSize: 11, marginTop: 2 }}>{meta}</Text>
    </View>
  );
}

function SheetBody({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Pressable onPress={() => undefined} style={{ backgroundColor: colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 20 + insets.bottom, gap: 10 }}>
      {children}
    </Pressable>
  );
}

function ReportSheet({ visible, message, conversationId, otherId, nickname, onClose }: {
  visible: boolean; message: ChatMessage | null; conversationId: string; otherId: string; nickname: string; onClose: (done?: string) => void;
}) {
  const { supabase } = useSignedIn();
  const [category, setCategory] = useState('harassment');
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    setBusy(true); setError('');
    try {
      await chatApi.report(supabase, conversationId, message?.id ?? null, category, details.trim());
      if (alsoBlock) await chatApi.setMessageBlock(supabase, otherId, true);
      setDetails('');
      onClose(alsoBlock ? 'রিপোর্ট পাঠানো হয়েছে এবং চ্যাট ব্লক করা হয়েছে।' : 'রিপোর্ট পাঠানো হয়েছে। অ্যাডমিন দেখবেন।');
    } catch (e) { setError(chatErrorText(e)); } finally { setBusy(false); }
  }
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => onClose()}>
      <Pressable style={{ flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end' }} onPress={() => onClose()}>
        <SheetBody>
          <H2>{`${nickname} কে রিপোর্ট`}</H2>
          {message ? <P small soft>{`মেসেজ: "${message.body.slice(0, 120)}"`}</P> : null}
          <ChipRow>
            {CHAT_REPORT_CATEGORIES.map(([key, label]) => <Chip key={key} label={label} active={category === key} onPress={() => setCategory(key)} />)}
          </ChipRow>
          <TextInput value={details} onChangeText={setDetails} maxLength={1000} multiline placeholder={category === 'other' ? 'কী হয়েছে লিখুন (দরকার)' : 'বিস্তারিত (ঐচ্ছিক)'}
            placeholderTextColor={colors.muted}
            style={{ minHeight: 70, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 10, backgroundColor: colors.input, color: colors.text }} />
          <ChipRow><Chip label={alsoBlock ? '✓ চ্যাট ব্লকও করুন' : 'চ্যাট ব্লকও করুন'} active={alsoBlock} onPress={() => setAlsoBlock(!alsoBlock)} /></ChipRow>
          {error ? <Banner text={error} /> : null}
          <Button label="রিপোর্ট পাঠান" busy={busy} onPress={() => void submit()} />
          <Button variant="ghost" label="বাতিল" onPress={() => onClose()} />
        </SheetBody>
      </Pressable>
    </Modal>
  );
}

/** Horizontal strip of people who are online now, each with a "বার্তা পাঠান" button (Listener home: online Guests). */
export function OnlinePeopleStrip({ title }: { title: string }) {
  const on = useChatOn();
  const { supabase } = useSignedIn();
  const [people, setPeople] = useState<ContactRow[]>([]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  usePoll(() => shared(supabase, 'contacts', () => chatApi.contacts(supabase)).then((l) => { if (alive.current) setPeople(l.filter((c) => c.online)); }), 30_000, on);
  if (!on) return null;
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: colors.ink, fontSize: 17, fontWeight: '800' }}>{title}</Text>
      {people.length === 0 ? <P soft small>এখন কেউ অনলাইনে নেই।</P> : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
          {people.map((c) => (
            <View key={c.user_id} style={{ width: 112, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, paddingVertical: 14, paddingHorizontal: 8, gap: 8, alignItems: 'center' }}>
              <View style={{ width: 58, height: 58, borderRadius: 29, borderWidth: 2.5, borderColor: colors.mint, backgroundColor: colors.deep, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: colors.mint, fontWeight: '800', fontSize: 22 }}>{c.nickname?.charAt(0) || '?'}</Text>
                <View style={{ position: 'absolute', right: 0, bottom: 0, width: 13, height: 13, borderRadius: 7, backgroundColor: colors.green, borderWidth: 2, borderColor: colors.card }} />
              </View>
              <Text style={{ color: colors.text, fontWeight: '800', fontSize: 14 }}>{c.nickname || 'গেস্ট'}</Text>
              <KnockButton userId={c.user_id} compact />
            </View>
          ))}
        </ScrollView>)}
    </View>
  );
}

