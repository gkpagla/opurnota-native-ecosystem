import { ListState } from '../ListState';
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { checkChatMessage, countWords } from '@opurnota/shared-core';
import { useSignedIn } from '../auth';
import { count, formatDateTime, formatTime, taka } from '../format';
import { useNav } from '../nav';
import { randomId } from '../supabase';
import { colors } from '../theme';
import { Banner, Button, Card, Chip, ChipRow, H2, P, Screen, SectionTitle, StatusPill } from '../ui';
import { useV3 } from '../v3';
import { CHAT_REPORT_CATEGORIES, chatApi, chatErrorText, type ChatMessage, type ChatStatus, type ContactRow, type ConversationRow } from './api';

/** Paid chat shows only on sandbox/staging builds and only when the server turns chat.paid_messages on. */
export function useChatOn() {
  const v3 = useV3();
  return v3.flag('chat.paid_messages');
}

function useChatStatus(on = true) {
  const { supabase } = useSignedIn();
  const [status, setStatus] = useState<ChatStatus | null>(null);
  const reload = useCallback(async () => {
    try { setStatus(await chatApi.status(supabase)); } catch { /* keep last */ }
  }, [supabase]);
  useEffect(() => {
    if (!on) return;
    void reload();
    const timer = setInterval(() => void reload(), 30_000);
    return () => clearInterval(timer);
  }, [on, reload]);
  return { status, reload };
}

/** "প্রতি মেসেজ ৳১" for a Guest, "আজ ফ্রি বাকি ৭/১০" for a Listener. */
export function priceLine(s: ChatStatus): string {
  if (s.role === 'a') return `প্রতি মেসেজ ${taka(s.guestPricePaisa)}`;
  if (s.freeLeft > 0) return `আজ ফ্রি বাকি ${count(s.freeLeft)}/${count(s.listenerFreePerDay)}`;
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
  const { status } = useChatStatus(on);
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
      await chatApi.knock(supabase, userId);
      onDone?.();
      nav.setTab('home'); nav.push({ name: 'messages', tab: 'requests' });
    } catch (e) { setError(chatErrorText(e)); } finally { setBusy(false); }
  }
  return (
    <View style={{ gap: 6 }}>
      {compact
        ? <Pressable accessibilityRole="button" accessibilityLabel="বার্তা পাঠান" disabled={busy} onPress={() => void knock()}
            style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 14, borderWidth: 1.5, borderColor: 'rgba(45,212,191,0.5)', backgroundColor: colors.tealSoft, paddingVertical: 8, opacity: busy ? 0.6 : 1 }}>
            <Text style={{ color: colors.mint, fontWeight: '800', fontSize: 12.5 }}>বার্তা</Text>
          </Pressable>
        : <Button variant="outline" label="✉ বার্তা পাঠান" busy={busy} onPress={() => void knock()} />}
      {error ? <Banner text={error} /> : null}
    </View>
  );
}

// Messages page --------------------------------------------------------------------------------------

export function MessagesScreen({ initialTab = 'chats' }: { initialTab?: 'chats' | 'requests' }) {
  const { supabase, profile, role } = useSignedIn();
  const nav = useNav();
  const [tab, setTab] = useState(initialTab);
  const [rows, setRows] = useState<ConversationRow[]>([]);
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const { status, reload: reloadStatus } = useChatStatus();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    try {
      const [list, people] = await Promise.all([chatApi.conversations(supabase), chatApi.contacts(supabase)]);
      setRows(list); setContacts(people); setError('');
    } catch (e) { setError(chatErrorText(e)); }
    setLoading(false);
    void reloadStatus();
  }, [supabase, reloadStatus]);

  useEffect(() => {
    void load();
    const channel = supabase.channel('chat-list-' + profile.id)
      .on('postgres_changes', { event: '*', schema: 'chat', table: 'conversations' }, () => void load())
      .subscribe();
    const timer = setInterval(() => void load(), 30_000);
    return () => { clearInterval(timer); void supabase.removeChannel(channel); };
  }, [supabase, profile.id, load]);

  const chats = rows.filter((r) => r.status === 'active' || r.status === 'closed' || (r.last_message_at && r.status !== 'requested'));
  const incoming = rows.filter((r) => r.status === 'requested' && !r.requested_by_me);
  const outgoing = rows.filter((r) => r.status === 'requested' && r.requested_by_me);
  const knockable = contacts.filter((c) => c.status !== 'active' && c.status !== 'requested');

  async function act(id: string, fn: () => Promise<unknown>) {
    setBusyId(id); setError('');
    try { await fn(); await load(); } catch (e) { setError(chatErrorText(e)); } finally { setBusyId(''); }
  }
  const open = (r: ConversationRow) => nav.push({ name: 'chat-thread', conversationId: r.conversation_id, otherId: r.other_id, nickname: r.other_nickname });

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
      <ChipRow>
        <Chip label="চ্যাট" active={tab === 'chats'} onPress={() => setTab('chats')} />
        <Chip label={`অনুরোধ${incoming.length ? ` (${count(incoming.length)})` : ''}`} active={tab === 'requests'} onPress={() => setTab('requests')} />
      </ChipRow>
      {error ? <ListState state="error" title={error} onRetry={() => { setLoading(true); void load(); }} /> : null}
      {loading ? <ListState state="loading" title="মেসেজ লোড হচ্ছে…" /> : null}

      {tab === 'chats' ? (
        <>
          {!loading && chats.length === 0 ? <ListState state="empty" title="এখনও কোনো চ্যাট নেই" detail="'অনুরোধ' ট্যাব থেকে কাউকে বার্তা পাঠান।" /> : null}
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
        </>
      ) : (
        <>
          <SectionTitle>আপনার কাছে আসা অনুরোধ</SectionTitle>
          {incoming.length === 0 ? <P soft small>কোনো নতুন অনুরোধ নেই।</P> : null}
          {incoming.map((r) => (
            <Card key={r.conversation_id}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Initial name={r.other_nickname} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontWeight: '800' }}>{r.other_nickname}</Text>
                  <Text style={{ color: colors.textSoft, fontSize: 12 }}>{`${formatDateTime(r.requested_at)} এ বার্তা পাঠিয়েছেন`}</Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button style={{ flex: 1 }} label="গ্রহণ করুন" busy={busyId === r.conversation_id} onPress={() => void act(r.conversation_id, async () => {
                  await chatApi.respond(supabase, r.conversation_id, true); open(r);
                })} />
                <Button style={{ flex: 1 }} variant="outline" label="না" onPress={() => void act(r.conversation_id, () => chatApi.respond(supabase, r.conversation_id, false))} />
              </View>
            </Card>
          ))}
          {outgoing.length > 0 ? <SectionTitle>আপনার পাঠানো অনুরোধ</SectionTitle> : null}
          {outgoing.map((r) => (
            <View key={r.conversation_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: colors.card }}>
              <Initial name={r.other_nickname} />
              <Text style={{ flex: 1, color: colors.text, fontWeight: '700' }}>{r.other_nickname}</Text>
              <StatusPill label="অপেক্ষায়" tone="amber" />
            </View>
          ))}
          <SectionTitle>{role === 'a' ? 'অনলাইন শ্রোতাকে বার্তা পাঠান' : 'আগের অতিথিকে বার্তা পাঠান'}</SectionTitle>
          {knockable.length === 0 ? <P soft small>{role === 'a' ? 'এখন কোনো শ্রোতা অনলাইনে নেই।' : 'আগে কথা হয়েছে এমন কোনো অতিথি নেই।'}</P> : null}
          {knockable.map((c) => (
            <View key={c.user_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
              <Initial name={c.nickname} online={c.online} />
              <Text style={{ flex: 1, color: colors.text, fontWeight: '700' }}>{c.nickname}</Text>
              <Button label="বার্তা পাঠান" busy={busyId === c.user_id} disabled={Boolean(status?.suspendedUntil)}
                onPress={() => void act(c.user_id, () => chatApi.knock(supabase, c.user_id))} />
            </View>
          ))}
        </>
      )}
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
  const { supabase, profile, role } = useSignedIn();
  const nav = useNav();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [conv, setConv] = useState<ConversationRow | null>(null);
  const { status, reload: reloadStatus } = useChatStatus();
  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState<{ text: string; tone: 'error' | 'info' } | null>(null);
  const [menu, setMenu] = useState(false);
  const [reportFor, setReportFor] = useState<ChatMessage | null | undefined>(undefined);
  const scroller = useRef<ScrollViewInstance>(null);

  const loadConv = useCallback(async () => {
    try { setConv((await chatApi.conversations(supabase)).find((r) => r.conversation_id === conversationId) ?? null); } catch { /* keep */ }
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
  const cost = status ? (role === 'a' ? taka(status.guestPricePaisa) : status.freeLeft > 0 ? 'ফ্রি' : taka(status.listenerPricePaisa)) : '';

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
    try { await chatApi.setMessageBlock(supabase, otherId, !blockedByMe); await loadConv(); setNotice({ tone: 'info', text: blockedByMe ? 'চ্যাট ব্লক তুলে নেওয়া হয়েছে।' : 'চ্যাট ব্লক করা হয়েছে। অডিও/ভিডিও কল আগের মতো থাকবে।' }); }
    catch (e) { setNotice({ tone: 'error', text: chatErrorText(e) }); }
  }
  async function closeChat() {
    setMenu(false);
    try { await chatApi.close(supabase, conversationId); await loadConv(); } catch (e) { setNotice({ tone: 'error', text: chatErrorText(e) }); }
  }

  const body = (
    <Screen fill title={nickname} subtitle={status ? priceLine(status) : undefined} onBack={() => nav.back()}
      right={<Pressable accessibilityRole="button" accessibilityLabel="আরও অপশন" onPress={() => setMenu(true)} hitSlop={10}
        style={{ width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.tealSoft }}>
        <Text style={{ color: colors.brandDark, fontSize: 20, fontWeight: '800' }}>⋯</Text>
      </Pressable>}>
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
        {notice ? <Banner tone={notice.tone} text={notice.text} /> : null}
        {notice?.text.startsWith('ব্যালেন্স কম') ? <Button variant="outline" label="টাকা যোগ করুন" onPress={() => nav.setTab('wallet')} /> : null}
        {suspended && status?.suspendedUntil ? <Banner text={suspendedText(status.suspendedUntil)} />
          : blockedByMe ? <P soft small>আপনি চ্যাট ব্লক করেছেন। অপশন (⋯) থেকে তুলে নিতে পারেন।</P>
          : conv && !active ? <P soft small>{conv.status === 'requested' ? 'অনুরোধ গ্রহণের অপেক্ষায়…' : "চ্যাটটি শেষ হয়েছে। বার্তা পেজ থেকে আবার বার্তা পাঠান।"}</P>
          : (
            <View style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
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
            <P soft small>চ্যাট ব্লক করলে সে আপনাকে বার্তা পাঠাতে পারবে না, চ্যাটে আপনাকে অনলাইনেও দেখবে না। অডিও/ভিডিও কল আলাদা, সেগুলো বন্ধ হবে না।</P>
            {active ? <Button variant="ghost" label="চ্যাট শেষ করুন" onPress={() => void closeChat()} /> : null}
          </SheetBody>
        </Pressable>
      </Modal>

      <ReportSheet visible={reportFor !== undefined} message={reportFor ?? null} conversationId={conversationId} otherId={otherId} nickname={nickname}
        onClose={(text) => { setReportFor(undefined); if (text) setNotice({ tone: 'info', text }); }} />
    </Screen>
  );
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
  useEffect(() => {
    if (!on) return;
    let alive = true;
    const load = () => chatApi.contacts(supabase).then((l) => { if (alive) setPeople(l.filter((c) => c.online)); }).catch(() => undefined);
    void load(); const t = setInterval(load, 20000);
    return () => { alive = false; clearInterval(t); };
  }, [on, supabase]);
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

