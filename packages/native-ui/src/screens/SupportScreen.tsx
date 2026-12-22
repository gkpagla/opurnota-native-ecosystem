import { ListState } from '../ListState';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { Image } from 'react-native';
import { useSignedIn } from '../auth';
import { pickPhoto } from '../photo-picker';
import { formatTime } from '../format';
import { colors } from '../theme';
import { Banner, Button, P, Screen } from '../ui';

export type SupportTopic = 'message' | 'report' | 'withdrawal';
type Message = { id: string; sender_id: string | null; kind: SupportTopic | 'payment'; body: string; created_at: string; expires_at: string | null; attachment_path?: string | null };
const titles: Record<string, string> = { payment: 'পেমেন্ট', withdrawal: 'উত্তোলন', report: 'রিপোর্ট' };

/** Live chat with admin (same tables and RPCs as the live web support chat). */
function ChatPhoto({ path }: { path: string }) {
  const { supabase } = useSignedIn();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    void supabase.storage.from('support-photos').createSignedUrl(path, 3600).then(({ data }) => setUrl(data?.signedUrl ?? null));
  }, [supabase, path]);
  return url ? <Image source={{ uri: url }} style={{ width: 200, height: 200, borderRadius: 12 }} resizeMode="cover" /> : <Text style={{ color: colors.muted }}>ছবি লোড হচ্ছে…</Text>;
}

export function SupportChat({ topic = 'message', notice }: { topic?: SupportTopic; notice?: string }) {
  const { supabase, profile } = useSignedIn();
  const userId = profile.id;
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [photos, setPhotos] = useState(false);
  const scroller = useRef<ScrollViewInstance>(null);
  const lastRead = useRef<string | undefined>(undefined);

  const load = useCallback(async () => {
    const query = (columns: string) => supabase.from('support_messages').select(columns).eq('user_id', userId)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(100);
    const [withPhotos, thread] = await Promise.all([
      query('id,sender_id,kind,body,created_at,expires_at,attachment_path'),
      supabase.from('support_threads').select('blocked').eq('user_id', userId).maybeSingle(),
    ]);
    // Server without the photo column yet: same chat as before, no photo button.
    const list = withPhotos.error ? await query('id,sender_id,kind,body,created_at,expires_at') : withPhotos;
    setPhotos(!withPhotos.error);
    setLoading(false);
    if (list.error || thread.error) { setError('চ্যাট লোড হয়নি। আবার খুলে দেখুন।'); return; }
    setError('');
    setMessages((current) => {
      const incoming = (list.data ?? []) as unknown as Message[];
      const known = new Set(incoming.map((m) => m.id));
      return [...incoming, ...current.filter((m) => !known.has(m.id))]
        .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)).slice(-100);
    });
    setBlocked(Boolean((thread.data as { blocked?: boolean } | null)?.blocked));
  }, [supabase, userId]);

  useEffect(() => {
    void load();
    const channel = supabase.channel('support-chat-' + userId)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'support_messages', filter: 'user_id=eq.' + userId }, (payload) => {
        const next = payload.new as Message;
        setMessages((prev) => prev.some((m) => m.id === next.id) ? prev : [...prev, next].slice(-100));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'support_threads', filter: 'user_id=eq.' + userId }, (payload) => {
        if (payload.new && 'blocked' in payload.new) setBlocked(Boolean((payload.new as { blocked?: boolean }).blocked));
      })
      .subscribe((state) => { if (state === 'SUBSCRIBED') void load(); });
    return () => { void supabase.removeChannel(channel); };
  }, [supabase, userId, load]);

  useEffect(() => {
    const nextExpiry = Math.min(...messages.flatMap(message =>
      message.expires_at ? [Date.parse(message.expires_at)] : []));
    if (!Number.isFinite(nextExpiry)) return;
    const expire = () => {
      const now = Date.now();
      setMessages(current => current.filter(message => !message.expires_at || Date.parse(message.expires_at) > now));
    };
    const timer = setTimeout(expire, Math.max(0, nextExpiry - Date.now()));
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') expire();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [messages]);

  const latestIncoming = [...messages].reverse().find((m) => m.sender_id !== userId)?.id;
  useEffect(() => {
    if (loading || !latestIncoming || lastRead.current === latestIncoming) return;
    void supabase.rpc('mark_support_read', { p_user: userId, p_message: latestIncoming }).then(({ error: e }) => {
      if (!e) lastRead.current = latestIncoming;
    });
  }, [supabase, userId, loading, latestIncoming]);

  async function send() {
    if (sending || !draft.trim() || blocked) return;
    setSending(true);
    setError('');
    const { error: e } = await supabase.rpc('send_support_message', { p_user_id: userId, p_body: draft.trim(), p_kind: topic });
    setSending(false);
    if (e) setError(e.message.includes('Account blocked') ? 'এই অ্যাকাউন্ট থেকে মেসেজ পাঠানো বন্ধ আছে।' : 'মেসেজ পাঠানো হয়নি। আবার চেষ্টা করুন।');
    else { setDraft(''); void load(); }
  }

  async function sendPhoto() {
    if (sending || blocked) return;
    const asset = await pickPhoto(false);
    if (!asset) return;
    if ((asset.fileSize ?? 0) > 5 * 1024 * 1024) { setError('ছবি ৫ MB এর বেশি।'); return; }
    setSending(true); setError('');
    try {
      const type = asset.mimeType === 'image/png' ? 'image/png' : asset.mimeType === 'image/webp' ? 'image/webp' : 'image/jpeg';
      const path = `${userId}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.${type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg'}`;
      const bytes = await (await fetch(asset.uri)).arrayBuffer();
      const up = await supabase.storage.from('support-photos').upload(path, bytes, { contentType: type });
      if (up.error) throw up.error;
      const { error: e } = await supabase.rpc('send_support_photo', { p_user_id: userId, p_path: path });
      if (e) throw e;
      void load();
    } catch { setError('ছবি পাঠানো হয়নি। আবার চেষ্টা করুন।'); }
    setSending(false);
  }

  return (
    <View style={{ flex: 1, gap: 8 }}>
      {notice ? <Banner tone="info" text={notice} /> : null}
      <ScrollView ref={scroller} style={{ flex: 1 }} contentContainerStyle={{ gap: 8, padding: 4 }}
        onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}>
        {loading && <ListState state="loading" title="চ্যাট লোড হচ্ছে…" />}
        {!loading && !error && messages.length === 0 && <ListState state="empty" title="এখনও কোনো বার্তা নেই" detail="এখান থেকে বার্তা পাঠান।" />}
        {messages.map((m) => {
          const mine = m.sender_id === userId;
          return (
            <View key={m.id} style={{ alignItems: mine ? 'flex-end' : 'flex-start' }}>
              <View style={{
                maxWidth: '88%', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8,
                backgroundColor: mine ? colors.brand : colors.card, borderWidth: mine ? 0 : 1, borderColor: colors.border,
              }}>
                {(m.expires_at || m.kind !== 'message') && <Text style={{ fontWeight: '700', fontSize: 12, color: mine ? colors.white : colors.text }}>{m.expires_at ? 'অস্থায়ী পেমেন্ট তথ্য' : titles[m.kind]}</Text>}
                {m.attachment_path ? <ChatPhoto path={m.attachment_path} /> : <Text style={{ color: mine ? colors.white : colors.text, fontSize: 14 }}>{m.body}</Text>}
                <Text style={{ color: mine ? '#CCFBF1' : colors.muted, fontSize: 11, marginTop: 2 }}>{formatTime(m.created_at)}</Text>
              </View>
            </View>
          );
        })}
      </ScrollView>
      {error ? <><Banner text={error} /><Button label="চ্যাট আবার লোড করুন" variant="outline" onPress={() => void load()} /></> : null}
      {blocked ? <P soft>এই অ্যাকাউন্ট থেকে বার্তা পাঠানো বন্ধ আছে।</P> : (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {photos ? <Pressable accessibilityRole="button" accessibilityLabel="ছবি পাঠান" onPress={() => void sendPhoto()} disabled={sending}
            style={{ minWidth: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 24 }}>🖼️</Text></Pressable> : null}
          <TextInput accessibilityLabel="বার্তা" value={draft} onChangeText={setDraft} maxLength={1000} multiline
            placeholder={topic === 'report' ? 'রিপোর্টের বিবরণ লিখুন' : "বার্তা লিখুন"} placeholderTextColor="#94A3B8"
            style={{ flex: 1, minHeight: 46, maxHeight: 120, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 12, backgroundColor: colors.white, color: colors.text }} />
          <Pressable accessibilityRole="button" accessibilityLabel="বার্তা পাঠান" onPress={() => void send()} disabled={sending || !draft.trim()}
            style={{ minWidth: 64, borderRadius: 14, backgroundColor: colors.brandDark, alignItems: 'center', justifyContent: 'center', opacity: sending || !draft.trim() ? 0.4 : 1 }}>
            <Text style={{ color: colors.white, fontWeight: '700' }}>পাঠান</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

export function SupportScreen() {
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen fill title="লাইভ চ্যাট" subtitle="অ্যাডমিনের সাথে সরাসরি কথা বলুন">
        <SupportChat />
      </Screen>
    </KeyboardAvoidingView>
  );
}

