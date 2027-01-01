import { ListState } from '../ListState';
import { createElement, useCallback, useEffect, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { Image } from 'react-native';
import { useSignedIn } from '../auth';
import { pickPhoto } from '../photo-picker';
import { formatTime } from '../format';
import { colors } from '../theme';
import { Banner, Button, P, Screen } from '../ui';

export type SupportTopic = 'message' | 'report' | 'withdrawal';
type Message = { id: string; sender_id: string | null; kind: SupportTopic | 'payment'; body: string; created_at: string; expires_at: string | null; attachment_path?: string | null;
  media_kind?: 'image' | 'video' | null; media_key?: string | null; media_thumb?: string | null; media_w?: number | null; media_h?: number | null };
const mediaPlaceholder = /^(📷 ছবি|🎬 ভিডিও)$/;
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

let mediaOrigin: string | null = null;

/**
 * Photo or video the admin sent to this user. The file is private: each time the chat is opened (and again on a
 * load error or before opening a video) the app asks the media server for a fresh one-hour link. An older app version
 * never gets here: it shows the placeholder text and the caption instead.
 */
function SupportMedia({ m }: { m: Message }) {
  const { supabase } = useSignedIn();
  const [urls, setUrls] = useState<Record<string, string> | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const keys = [m.media_key, m.media_thumb].filter((k): k is string => !!k);

  const sign = useCallback(async (): Promise<Record<string, string>> => {
    if (!mediaOrigin) {
      const base = await supabase.rpc('support_media_base');
      if (base.error || typeof base.data !== 'string' || !base.data) throw new Error('base');
      mediaOrigin = base.data.replace(/\/m\/?$/, '');
    }
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error('auth');
    const r = await fetch(mediaOrigin + '/s/sign', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ keys }) });
    if (!r.ok) throw new Error('sign');
    return ((await r.json()) as { urls?: Record<string, string> }).urls ?? {};
  }, [supabase, keys.join('|')]);

  useEffect(() => {
    let live = true;
    sign().then((u) => { if (live) { setUrls(u); setFailed(false); } }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [sign, round]);

  const ratio = m.media_w && m.media_h ? Math.min(2, Math.max(0.5, m.media_h / m.media_w)) : 0.75;
  const box = { width: 220, height: Math.round(220 * ratio), borderRadius: 12, backgroundColor: '#0B1F24' } as const;
  const url = m.media_key ? urls?.[m.media_key] : undefined;
  if (failed || (urls && !url)) {
    return <Text style={{ color: colors.muted, fontSize: 13 }}>ফাইলটি এখন খোলা যাচ্ছে না (৭ দিন পর মুছে যায়)।</Text>;
  }
  if (!url) return <Text style={{ color: colors.muted, fontSize: 13 }}>লোড হচ্ছে…</Text>;
  const thumb = m.media_thumb ? urls?.[m.media_thumb] : undefined;
  const openFresh = async () => {
    try { const fresh = (await sign())[m.media_key as string]; if (fresh) await Linking.openURL(fresh); } catch { setFailed(true); }
  };
  if (m.media_kind === 'image') {
    return (
      <Pressable accessibilityRole="imagebutton" accessibilityLabel="ছবি" onPress={() => void openFresh()}>
        <Image source={{ uri: url }} style={box} resizeMode="cover" onError={() => { if (round < 1) setRound(1); else setFailed(true); }} />
      </Pressable>
    );
  }
  if (Platform.OS === 'web') {
    return createElement('video', { src: url, poster: thumb, controls: true, preload: 'none', playsInline: true,
      style: { width: 220, maxWidth: '100%', borderRadius: 12, backgroundColor: '#0B1F24' } });
  }
  // The installed app has no video player: the thumbnail opens the video in the browser.
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="ভিডিও চালু করুন" onPress={() => void openFresh()}
      style={[box, { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }]}>
      {thumb ? <Image source={{ uri: thumb }} style={[box, { position: 'absolute' }]} resizeMode="cover" /> : null}
      <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: 'white', fontSize: 22 }}>▶</Text>
      </View>
    </Pressable>
  );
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
    const [withMedia, thread] = await Promise.all([
      query('id,sender_id,kind,body,created_at,expires_at,attachment_path,media_kind,media_key,media_thumb,media_w,media_h'),
      supabase.from('support_threads').select('blocked').eq('user_id', userId).maybeSingle(),
    ]);
    // Server without the media columns yet: the chat as before (photo column), then without it.
    const withPhotos = withMedia.error ? await query('id,sender_id,kind,body,created_at,expires_at,attachment_path') : withMedia;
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
                {m.attachment_path ? <ChatPhoto path={m.attachment_path} /> : (
                  <View style={{ gap: 6 }}>
                    {m.media_kind && m.media_key ? <SupportMedia m={m} /> : null}
                    {!(m.media_kind && mediaPlaceholder.test(m.body)) && <Text style={{ color: mine ? colors.white : colors.text, fontSize: 14 }}>{m.body}</Text>}
                  </View>
                )}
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
            style={{ flex: 1, minHeight: 46, maxHeight: 120, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 12, backgroundColor: colors.input, color: colors.text }} />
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
      <Screen fill title="হেল্পলাইন" subtitle="সমস্যা হলে মেসেজ করুন, অ্যাডমিন উত্তর দেবেন">
        <SupportChat />
      </Screen>
    </KeyboardAvoidingView>
  );
}

