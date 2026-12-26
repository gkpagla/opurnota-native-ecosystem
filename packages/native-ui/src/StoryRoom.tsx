import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, FlatList, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSignedIn } from './auth';
import { colors } from './theme';

const emojis = ['👍','❤️','😂','😮','😢','😡'];
type Message = {
  reactions: Record<string, { count: number; mine: boolean }>;
  id: string; sender: string; nickname: string; role: 'a' | 'b';
  avatar_url: string | null; sent_at: string; body: string;
};
type Feed = { messages: Message[]; ready: boolean; price: number; left: number; balance: number };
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
  useEffect(() => {
    if (!feed?.ready) return;
    if (seen === null || expanded) setSeen(newest);
  }, [feed?.ready, expanded, newest, seen]);

  async function send() {
    const text = draft.trim();
    if (!text || sending.current || !feed?.ready) return;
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
          : reason.includes('chat_suspended') ? 'চ্যাট সাময়িক বন্ধ।' : 'পাঠানো যায়নি। আবার চেষ্টা করুন।');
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
  const room = (
    <View style={styles.room}>
      <Pressable onPress={() => expand(!expanded)} accessibilityRole="button"
        accessibilityLabel={expanded ? 'ছোট করুন' : 'খুলুন'} style={styles.header}>
        <View style={styles.dot} />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>সবাই মিলে গল্প</Text>
          {!expanded && latest ? <Text numberOfLines={1} style={styles.preview}>{latest.nickname}: {latest.body}</Text> : null}
        </View>
        {unread > 0 ? <View style={styles.badge}><Text style={styles.badgeText}>{unread > 99 ? '৯৯+' : String(unread).replace(/\d/g, d => digits[Number(d)] ?? d)}</Text></View> : null}
        <Text style={{ color: colors.mint, fontSize: 16 }}>{expanded ? '▴' : '▾'}</Text>
      </Pressable>
      {expanded && (
        <View style={{ gap: 6 }}>
      <FlatList inverted nestedScrollEnabled style={{ height: 290 }} data={rows} keyExtractor={m => m.id}
        keyboardShouldPersistTaps="handled"
        ListFooterComponent={rows.length >= 40 ?
          <Pressable onPress={() => void history()}><Text style={styles.small}>আগের মেসেজ দেখুন</Text></Pressable> : undefined}
        renderItem={({ item }) => (
          <Pressable onLongPress={() => setPicker(picker === item.id ? null : item.id)} style={[styles.bubble, item.sender === profile.id && { backgroundColor: '#18464A' }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              {item.avatar_url ? <Image source={{ uri: item.avatar_url }} style={styles.avatar} /> :
                <Text style={[styles.avatar, styles.small]}>{item.nickname?.slice(0, 1) || 'অ'}</Text>}
              <Text style={{ color: colors.gold, flex: 1, fontSize: 12, fontWeight: '700' }}>{item.nickname}</Text>
            </View>
            <Text style={[styles.small, { textAlign: 'left' }]}>{item.role === 'a' ? 'Guest' : 'শ্রোতা'} · {new Date(item.sent_at).toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })}</Text>
            <Text style={{ color: '#F5FAFA', fontSize: 14 }}>{item.body}</Text>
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
          </Pressable>
        )} />
      {!!typing && <Text style={styles.small}>{typing}</Text>}
      {!!error && <Text style={{ color: '#FFB09D', fontSize: 12 }}>{error}</Text>}
      <View style={styles.inputRow}>
        <TextInput value={draft} onChangeText={value => { setDraft(value); setError(''); if (value) announce.current(); }}
          editable={!busy} maxLength={1000} placeholder="লিখুন…" placeholderTextColor="#A5C5C9"
          onSubmitEditing={() => void send()} style={{ flex: 1, color: 'white', padding: 6 }} />
        <Pressable disabled={busy} accessibilityRole="button" accessibilityLabel="পাঠান"
          style={styles.send} onPress={() => void send()}><Text>{busy ? '…' : '➤'}</Text></Pressable>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={styles.small}>{profile.role === 'b' ? 'আজ ফ্রি বাকি ' + feed.left + 'টি · এরপর ' : ''}{money(feed.price)}/মেসেজ</Text>
        <Text style={styles.small}>নম্বর ও লিংক নিষিদ্ধ</Text>
      </View>
        </View>
      )}
    </View>
  );
  return room;
}

const styles = StyleSheet.create({
  room: { backgroundColor: '#0D262C', borderWidth: 1, borderColor: '#23545A', borderRadius: 20, padding: 8, gap: 6 },
  header: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, gap: 4 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#2DD4BF' },
  preview: { color: '#9BC0C8', fontSize: 12, marginTop: 2 },
  badge: { minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, backgroundColor: '#EF4444', alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: 'white', fontSize: 11, fontWeight: '700' },
  title: { fontSize: 15, fontWeight: '800', color: colors.gold },
  small: { color: '#98DAD3', fontSize: 11, textAlign: 'center' },
  avatar: { width: 22, height: 22, lineHeight: 22, borderRadius: 11, backgroundColor: '#285058' },
  bubble: { gap: 4, padding: 8, backgroundColor: '#102032', marginVertical: 4, borderRadius: 13 },
  inputRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.deep, borderRadius: 14 },
  send: { width: 40, height: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.mint, borderRadius: 13 },
});
