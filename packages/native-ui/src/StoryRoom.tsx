import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { createElement, useCallback, useEffect, useRef, useState } from 'react';
import { AppState, FlatList, Image, Linking, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSignedIn } from './auth';
import { colors } from './theme';

const emojis = ['👍','❤️','😂','😮','😢','😡'];
type Message = {
  reactions: Record<string, { count: number; mine: boolean }>;
  id: string; sender: string; nickname: string; role: 'a' | 'b' | 'admin';
  avatar_url: string | null; sent_at: string; body: string;
  media_kind?: 'image' | 'video' | null; media_key?: string | null; media_thumb?: string | null; media_w?: number | null; media_h?: number | null;
};
type Feed = { messages: Message[]; ready: boolean; price: number; left: number; balance: number; admin_only?: boolean; media_base?: string | null };
const mediaPlaceholder = /^(📷 ছবি|🎬 ভিডিও)$/;
const MEDIA_WIDTH = 220;
const digits = '০১২৩৪৫৬৭৮৯';
const money = (paisa: number) => (paisa / 100).toFixed(2) + '৳';
const warning = 'নম্বর বা লিংক পাঠানো যাবে না।';

function blocked(text: string) {
  const ascii = text.replace(/[০-৯]/g, d => String(digits.indexOf(d)));
  return /https?:\/\/|www\.|[\p{L}\d-]+\.\p{L}{2,}/iu.test(ascii)
    || /\d{7}/.test(ascii.replace(/[\s.()+-]/g, ''));
}

export function StoryRoom({ onPaid }: { standalone?: boolean; onPaid: () => void }) {
  const { supabase, profile } = useSignedIn();
  const [feed, setFeed] = useState<Feed>();
  const [expanded, expand] = useState(false);
  const [seen, setSeen] = useState<number | null>(null);
  const [seenLoaded, setSeenLoaded] = useState(false);
  const seenKey = 'opurnota.story.seen.' + profile.id;
  const channelName = useRef('everyone_story_' + Math.random().toString(36).slice(2, 9)).current;
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState('');
  const [picker, setPicker] = useState<string | null>(null);
  const reacting = useRef(false);
  const [older, setOlder] = useState<Message[]>([]);
  const [active, setActive] = useState(AppState.currentState === 'active');
  const retry = useRef<{ id: string; text: string } | null>(null);
  const sending = useRef(false);
  const announce = useRef(() => {});
  const sequence = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    const result = await supabase.rpc('story_feed');
    if (request !== sequence.current) return;
    if (!result.error) setFeed(result.data as Feed);
  }, [supabase]);

  const updateReaction = useCallback(async (id: string) => {
    const { data, error } = await supabase.rpc('story_reactions_for', { p_message: id });
    if (error || !data) return;
    const update = (m: Message) => m.id === id ? { ...m, reactions: data as Message['reactions'] } : m;
    setFeed(current => current && { ...current, messages: current.messages.map(update) });
    setOlder(list => list.map(update));
  }, [supabase]);

  async function react(item: Message, emoji: string) {
    if (reacting.current) return;
    reacting.current = true;
    setPicker(null);
    setError('');
    try {
      const { error } = await supabase.rpc('story_react', {
        p_message: item.id, p_emoji: item.reactions[emoji]?.mine ? null : emoji,
      });
      if (error) setError('রিঅ্যাকশন দেওয়া যায়নি।');
      else await updateReaction(item.id);
    } finally {
      reacting.current = false;
    }
  }

  useEffect(() => {
    const sub = AppState.addEventListener('change', state => setActive(state === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!active) return;
    void refresh();
    let channel: ReturnType<typeof supabase.channel>;
    try { channel = supabase.channel(channelName); } catch { return; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    channel.on('broadcast', { event: 'refresh' }, () => {
      if (!pending) pending = setTimeout(() => { pending = undefined; void refresh(); }, 350);
    }).on('broadcast', { event: 'reaction' }, ({ payload }) => {
      if (typeof payload?.message === 'string') void updateReaction(payload.message);
    }).on('broadcast', { event: 'typing' }, ({ payload }) => {
      if (typeof payload?.name !== 'string') return;
      setTyping(payload.name.slice(0, 30) + ' লিখছেন…');
      clearTimeout(timer);
      timer = setTimeout(() => setTyping(''), 2400);
    });
    try {
      channel.subscribe(status => { if (status === 'SUBSCRIBED') void refresh(); });
    } catch { /* polling keeps it working */ }
    announce.current = () => {
      if (Date.now() - last < 1600) return;
      last = Date.now();
      void channel.send({ type: 'broadcast', event: 'typing', payload: { name: profile.nickname } });
    };
    const sync = setInterval(() => void refresh(), 60000);
    return () => {
      clearInterval(sync);
      clearTimeout(timer);
      clearTimeout(pending);
      announce.current = () => {};
      try { void supabase.removeChannel(channel); } catch { /* ignore */ }
    };
  }, [active, profile.id, profile.nickname, refresh, updateReaction, supabase, channelName]);

  const newest = feed?.messages.reduce((t, m) => Math.max(t, Date.parse(m.sent_at)), 0) ?? 0;
  // The "last seen" time is kept on the phone, so the unread count also covers messages that came while the app was closed.
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(seenKey).then(value => {
      const saved = Number(value);
      if (alive && Number.isFinite(saved) && saved > 0) setSeen(saved);
    }).catch(() => undefined).finally(() => { if (alive) setSeenLoaded(true); });
    return () => { alive = false; };
  }, [seenKey]);
  useEffect(() => {
    if (!feed?.ready || !seenLoaded) return;
    if (seen === null || expanded) setSeen(newest);
  }, [feed?.ready, seenLoaded, expanded, newest, seen]);
  useEffect(() => {
    if (seenLoaded && seen !== null) AsyncStorage.setItem(seenKey, String(seen)).catch(() => undefined);
  }, [seenLoaded, seen, seenKey]);
  // Tell the server once when the user opens the group and there is a newer message than last time, so the admin can see who has seen a message.
  const reported = useRef(0);
  useEffect(() => {
    if (!feed?.ready || !expanded || newest <= reported.current) return;
    reported.current = newest;
    void Promise.resolve(supabase.rpc('story_mark_seen', { p_upto: new Date(newest).toISOString() })).catch(() => undefined);
  }, [feed?.ready, expanded, newest, supabase]);

  async function send() {
    const text = draft.trim();
    if (!text || sending.current || !feed?.ready || feed.admin_only) return;
    if (blocked(text)) return setError(warning);
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      if (retry.current?.text !== text) retry.current = { id: randomUUID(), text };
      const result = await supabase.rpc('story_send', { p_id: retry.current.id, p_body: text });
      if (result.error) {
        const reason = result.error.message;
        setError(reason.includes('contact_blocked') ? warning
          : reason.includes('balance') ? 'ব্যালেন্স যথেষ্ট নয়।'
          : reason.includes('invalid_length') ? 'আরও ছোট করে লিখুন।'
          : reason.includes('chat_suspended') ? 'চ্যাট সাময়িক বন্ধ।'
          : reason.includes('story_admin_only') ? 'এখন শুধু অ্যাডমিন মেসেজ দিতে পারবেন।' : 'পাঠানো যায়নি। আবার চেষ্টা করুন।');
        if (reason.includes('story_admin_only')) void refresh();
        return;
      }
      retry.current = null;
      setDraft('');
      onPaid();
      await refresh();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  if (!feed?.ready) return null;
  const rows = [...new Map([...feed.messages, ...older].map(m => [m.id, m])).values()]
    .filter(m => Date.parse(m.sent_at) > Date.now() - 7 * 86400000);
  const oldest = rows[rows.length - 1];
  async function history() {
    if (!oldest) return;
    const result = await supabase.rpc('story_feed', { p_before: oldest.sent_at, p_id: oldest.id });
    if (!result.error) setOlder(list => [...list, ...(result.data as Feed).messages]);
  }

  const unread = expanded || seen === null ? 0
    : rows.filter(m => m.sender !== profile.id && Date.parse(m.sent_at) > seen).length;
  const latest = rows[0];
  const bn = (n: number) => String(n).replace(/\d/g, d => digits[Number(d)] ?? d);
  const room = (
    <View style={styles.room}>
      <Pressable onPress={() => expand(!expanded)} accessibilityRole="button"
        accessibilityLabel={expanded ? 'ছোট করুন' : 'খুলুন'} style={styles.header}>
        <View style={styles.dotHalo}><View style={styles.dot} /></View>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={styles.title}>সবাই মিলে গল্প</Text>
            <View style={styles.livePill}><Text style={styles.liveText}>লাইভ</Text></View>
          </View>
          {latest ? <Text numberOfLines={1} style={styles.preview}>{latest.nickname}: {latest.body}</Text> : null}
        </View>
        {unread > 0 ? <View style={styles.badge}><Text style={styles.badgeText}>{unread > 99 ? '৯৯+' : bn(unread)}</Text></View> : null}
        <View style={styles.chevron}><Text style={{ color: colors.mint, fontSize: 15, fontWeight: '800' }}>{expanded ? '︿' : '﹀'}</Text></View>
      </Pressable>
      {expanded && (
        <View>
          <View style={styles.line} />
          <FlatList inverted nestedScrollEnabled style={{ height: 330 }} contentContainerStyle={{ padding: 12, gap: 12 }}
            data={rows} keyExtractor={m => m.id} keyboardShouldPersistTaps="handled"
            ListFooterComponent={rows.length >= 40 ?
              <Pressable onPress={() => void history()}><Text style={styles.small}>আগের মেসেজ দেখুন</Text></Pressable> : undefined}
            renderItem={({ item }) => {
              const guest = item.role === 'a';
              const admin = item.role === 'admin';
              const tone = guest ? colors.gold : admin ? colors.coral : colors.mint;
              const time = new Date(item.sent_at).toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' });
              return (
                <View style={{ flexDirection: guest ? 'row-reverse' : 'row', alignItems: 'flex-start', gap: 8 }}>
                  {item.avatar_url ? <Image source={{ uri: item.avatar_url }} style={styles.avatarImg} /> :
                    <View style={[styles.avatarBox, { borderColor: tone, backgroundColor: guest ? 'rgba(242,201,107,0.15)' : admin ? 'rgba(249,115,22,0.15)' : 'rgba(45,212,191,0.15)' }]}>
                      <Text style={{ color: tone, fontWeight: '800', fontSize: 14 }}>{item.nickname?.slice(0, 1) || 'অ'}</Text></View>}
                  <View style={{ flexShrink: 1, maxWidth: '80%', alignItems: guest ? 'flex-end' : 'flex-start', gap: 4 }}>
                    <View style={{ flexDirection: guest ? 'row-reverse' : 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={{ color: tone, fontWeight: '800', fontSize: 13 }}>{item.nickname}</Text>
                      <View style={styles.rolePill}><Text style={styles.metaText}>{guest ? 'Guest' : admin ? 'Admin' : 'শ্রোতা'}</Text></View>
                      <Text style={styles.metaText}>• {time}</Text>
                    </View>
                    {!!item.media_kind && !!item.media_key && !!feed.media_base && (() => {
                      const base = feed.media_base as string;
                      const url = base + item.media_key;
                      const ratio = item.media_w && item.media_h ? Math.min(2, Math.max(0.5, item.media_h / item.media_w)) : 0.75;
                      const box = { width: MEDIA_WIDTH, height: Math.round(MEDIA_WIDTH * ratio), borderRadius: 14, backgroundColor: '#0B1F24' } as const;
                      if (item.media_kind === 'image') {
                        return (
                          <Pressable accessibilityRole="imagebutton" accessibilityLabel="ছবি" onPress={() => void Linking.openURL(url).catch(() => {})}
                            onLongPress={() => setPicker(picker === item.id ? null : item.id)}>
                            <Image source={{ uri: url }} style={box} resizeMode="cover" />
                          </Pressable>
                        );
                      }
                      if (Platform.OS === 'web') {
                        return createElement('video', { src: url, poster: item.media_thumb ? base + item.media_thumb : undefined, controls: true, preload: 'none',
                          playsInline: true, style: { width: MEDIA_WIDTH, maxWidth: '100%', borderRadius: 14, backgroundColor: '#0B1F24' } });
                      }
                      return (
                        <Pressable accessibilityRole="button" accessibilityLabel="ভিডিও চালু করুন" onPress={() => void Linking.openURL(url).catch(() => {})}
                          onLongPress={() => setPicker(picker === item.id ? null : item.id)}
                          style={[box, { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }]}>
                          {item.media_thumb ? <Image source={{ uri: base + item.media_thumb }} style={[box, { position: 'absolute' }]} resizeMode="cover" /> : null}
                          <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}>
                            <Text style={{ color: 'white', fontSize: 22 }}>▶</Text>
                          </View>
                        </Pressable>
                      );
                    })()}
                    {!(item.media_kind && mediaPlaceholder.test(item.body)) && <Pressable onLongPress={() => setPicker(picker === item.id ? null : item.id)}
                      style={[styles.bubble, { borderColor: guest ? 'rgba(242,201,107,0.55)' : 'rgba(45,212,191,0.3)' }, item.sender === profile.id && { backgroundColor: '#18464A' }]}>
                      <Text style={{ color: '#F5FAFA', fontSize: 15 }}>{item.body}</Text>
                    </Pressable>}
                    <View style={{ flexDirection: 'row', gap: 4, flexWrap: 'wrap' }}>
                      {emojis.map(emoji => {
                        const reaction = item.reactions[emoji];
                        if (!reaction && picker !== item.id) return null;
                        return (
                          <Pressable key={emoji} accessibilityRole="button" accessibilityState={{ selected: !!reaction?.mine }}
                            onPress={() => void react(item, emoji)}
                            style={{ padding: 5, borderRadius: 12, backgroundColor: reaction?.mine ? '#286767' : '#203849' }}>
                            <Text style={{ color: 'white' }}>{emoji}{reaction ? ' ' + reaction.count : ''}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </View>
              );
            }} />
          {!!typing && <Text style={styles.small}>{typing}</Text>}
          <View style={styles.line} />
          {feed.admin_only ? (
            <View style={{ padding: 14 }}>
              <Text style={{ color: colors.gold, fontSize: 14, fontWeight: '700', textAlign: 'center' }}>এখন শুধু অ্যাডমিন মেসেজ দিতে পারবেন।</Text>
            </View>
          ) : (
            <View style={{ padding: 12, gap: 8 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ color: colors.gold, fontSize: 13, fontWeight: '700' }}>{profile.role === 'b' && feed.left > 0 ? 'আজ ফ্রি বাকি ' + bn(feed.left) + 'টি · এরপর ' : ''}{money(feed.price)} / মেসেজ</Text>
                <Text style={{ color: colors.coral, fontSize: 13, fontWeight: '700' }}>নম্বর ও লিংক নিষিদ্ধ</Text>
              </View>
              {!!error && <Text style={{ color: '#FFB09D', fontSize: 12 }}>{error}</Text>}
              <View style={styles.inputRow}>
                <TextInput value={draft} onChangeText={value => { setDraft(value); setError(''); if (value) announce.current(); }}
                  editable={!busy} maxLength={1000} placeholder="লিখুন…" placeholderTextColor="#7FA3A8"
                  onSubmitEditing={() => void send()} style={{ flex: 1, color: 'white', fontSize: 15, paddingVertical: 10 }} />
                <Pressable disabled={busy} accessibilityRole="button" accessibilityLabel="পাঠান"
                  style={styles.send} onPress={() => void send()}><Text style={{ color: '#062024', fontSize: 18, fontWeight: '800' }}>{busy ? '…' : '➤'}</Text></Pressable>
              </View>
            </View>
          )}
        </View>
      )}
    </View>
  );
  return room;
}

const styles = StyleSheet.create({
  room: { backgroundColor: '#0B1F24', borderWidth: 1, borderColor: '#23545A', borderRadius: 22, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16, gap: 12 },
  dotHalo: { width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(45,212,191,0.22)', alignItems: 'center', justifyContent: 'center' },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#2DD4BF' },
  livePill: { borderRadius: 999, borderWidth: 1, borderColor: 'rgba(45,212,191,0.6)', backgroundColor: 'rgba(45,212,191,0.12)', paddingHorizontal: 9, paddingVertical: 2 },
  liveText: { color: '#2DD4BF', fontSize: 11, fontWeight: '700' },
  preview: { color: '#9BC0C8', fontSize: 13, marginTop: 3 },
  badge: { minWidth: 26, height: 26, paddingHorizontal: 7, borderRadius: 13, backgroundColor: '#EF4444', alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: 'white', fontSize: 13, fontWeight: '800' },
  chevron: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#12343A', borderWidth: 1, borderColor: '#23545A', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, fontWeight: '800', color: colors.gold },
  line: { height: 1, backgroundColor: 'rgba(255,255,255,0.09)' },
  small: { color: '#98DAD3', fontSize: 11, textAlign: 'center' },
  metaText: { color: '#8CB2BA', fontSize: 11 },
  rolePill: { borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.07)', paddingHorizontal: 7, paddingVertical: 1 },
  avatarBox: { width: 34, height: 34, borderRadius: 17, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  avatarImg: { width: 34, height: 34, borderRadius: 17 },
  bubble: { paddingHorizontal: 14, paddingVertical: 9, backgroundColor: '#122E35', borderWidth: 1, borderRadius: 18 },
  inputRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#08171B', borderWidth: 1, borderColor: 'rgba(45,212,191,0.35)', borderRadius: 999, paddingLeft: 16, paddingRight: 5, paddingVertical: 4 },
  send: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.mint, borderRadius: 20 },
});
