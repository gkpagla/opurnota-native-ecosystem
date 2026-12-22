import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { formatTime } from '@opurnota/native-ui/src/admin-kit';
import { useAdmin } from './session';
import { supabase } from './supabase';
import { colors } from './theme';
import { Btn, Note } from './ui';
import { useAdminCall } from './useAdminCall';

type Msg = { id: string; side: 'user' | 'admin' | 'system'; admin_name: string | null; kind: string; body: string; created_at: string; attachment_path: string | null };

function Photo({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    void supabase.storage.from('support-photos').createSignedUrl(path, 3600).then(({ data }) => setUrl(data?.signedUrl ?? null));
  }, [path]);
  return url ? <Image source={{ uri: url }} style={{ width: 220, height: 220, borderRadius: 12 }} resizeMode="cover" /> : <ActivityIndicator />;
}

export function Chat({ userId, name, onBack }: { userId: string; name: string; onBack: () => void }) {
  const { can } = useAdmin();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [older, setOlder] = useState(false);
  const call = useAdminCall(userId);
  const lastRead = useRef('');

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('admin_app_thread', { p_user: userId, p_before: null });
    if (e) { setError('চ্যাট লোড হয়নি।'); return; }
    const latest = (data ?? []) as Msg[];
    setError('');
    setMsgs((prev) => {
      const map = new Map(prev.map((m) => [m.id, m]));
      latest.forEach((m) => map.set(m.id, m));
      return [...map.values()].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
    });
    setOlder(latest.length === 50);
  }, [userId]);

  useEffect(() => {
    void load();
    const channel = supabase.channel('admin-chat-' + userId)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'support_messages', filter: 'user_id=eq.' + userId }, () => { void load(); })
      .subscribe((s) => { if (s === 'SUBSCRIBED') void load(); });
    return () => { void supabase.removeChannel(channel); };
  }, [userId, load]);

  const newest = msgs[0]?.id;
  useEffect(() => {
    if (!newest || lastRead.current === newest) return;
    void supabase.rpc('mark_support_read', { p_user: userId, p_message: newest }).then(({ error: e }) => { if (!e) lastRead.current = newest; });
  }, [newest, userId]);

  async function loadOlder() {
    const last = msgs[msgs.length - 1];
    if (!last) return;
    const { data } = await supabase.rpc('admin_app_thread', { p_user: userId, p_before: last.created_at });
    const rows = (data ?? []) as Msg[];
    setMsgs((prev) => [...prev, ...rows.filter((r) => !prev.some((p) => p.id === r.id))]);
    setOlder(rows.length === 50);
  }

  async function send() {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('send_support_message', { p_user_id: userId, p_body: body, p_kind: 'message' });
    setBusy(false);
    if (e) { setError('মেসেজ পাঠানো যায়নি।'); return; }
    setDraft(''); await load();
  }

  async function sendPhoto(camera: boolean) {
    if (busy) return;
    setError('');
    try {
      if (camera) {
        const p = await ImagePicker.requestCameraPermissionsAsync();
        if (!p.granted) { setError('ক্যামেরার অনুমতি দিন।'); return; }
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6, exif: false };
      const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      const asset = result.canceled ? null : result.assets[0];
      if (!asset) return;
      if ((asset.fileSize ?? 0) > 5 * 1024 * 1024) { setError('ছবি ৫ MB এর বেশি।'); return; }
      setBusy(true);
      const type = asset.mimeType === 'image/png' ? 'image/png' : asset.mimeType === 'image/webp' ? 'image/webp' : 'image/jpeg';
      const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
      const path = `${userId}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const bytes = await (await fetch(asset.uri)).arrayBuffer();
      const up = await supabase.storage.from('support-photos').upload(path, bytes, { contentType: type });
      if (up.error) throw up.error;
      const { error: e } = await supabase.rpc('send_support_photo', { p_user_id: userId, p_path: path });
      if (e) throw e;
      await load();
    } catch {
      setError('ছবি পাঠানো যায়নি।');
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderBottomWidth: 1, borderColor: colors.border, backgroundColor: colors.white }}>
        <Pressable accessibilityLabel="পেছনে" onPress={onBack} hitSlop={12}><Text style={{ fontSize: 22, color: colors.brandDark }}>←</Text></Pressable>
        <Text style={{ flex: 1, fontWeight: '800', fontSize: 16, color: colors.text }} numberOfLines={1}>{name}</Text>
        {call.phase === 'idle' || call.phase === 'done'
          ? <Btn label="📞 কল" onPress={() => void call.start()} style={{ minHeight: 38, paddingHorizontal: 12 }} />
          : <Btn label={call.phase === 'ringing' ? 'রিং হচ্ছে… বাতিল' : 'কল শেষ করুন'} kind="danger" onPress={() => void call.end()} style={{ minHeight: 38, paddingHorizontal: 12 }} />}
      </View>
      {call.note ? <View style={{ padding: 8 }}><Note text={call.note} /></View> : null}
      {error ? <View style={{ padding: 8 }}><Note tone="error" text={error} /></View> : null}
      <FlatList inverted data={msgs} keyExtractor={(m) => m.id} contentContainerStyle={{ padding: 10, gap: 8 }}
        onEndReached={() => { if (older) void loadOlder(); }}
        renderItem={({ item }) => {
          const mine = item.side === 'admin';
          return (
            <View style={{ alignItems: item.side === 'system' ? 'center' : mine ? 'flex-end' : 'flex-start' }}>
              <View style={{ maxWidth: '86%', borderRadius: 16, padding: 10, backgroundColor: mine ? colors.mine : colors.card, borderWidth: 1, borderColor: colors.border, gap: 4 }}>
                {item.side === 'admin' ? <Text style={{ fontSize: 11, fontWeight: '700', color: colors.brandDark }}>{item.admin_name ?? 'অ্যাডমিন'}</Text> : null}
                {item.attachment_path ? <Photo path={item.attachment_path} /> : <Text style={{ color: colors.text, fontSize: 15 }}>{item.body}</Text>}
                <Text style={{ fontSize: 11, color: colors.muted, textAlign: 'right' }}>{formatTime(item.created_at)}</Text>
              </View>
            </View>
          );
        }} />
      {can('support.manage') ? (
        <View style={{ flexDirection: 'row', gap: 6, padding: 8, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.white, alignItems: 'flex-end' }}>
          <Pressable accessibilityLabel="গ্যালারি থেকে ছবি" onPress={() => void sendPhoto(false)} disabled={busy} hitSlop={6}
            style={{ minHeight: 46, justifyContent: 'center' }}><Text style={{ fontSize: 24 }}>🖼️</Text></Pressable>
          <Pressable accessibilityLabel="ক্যামেরায় ছবি তুলুন" onPress={() => void sendPhoto(true)} disabled={busy} hitSlop={6}
            style={{ minHeight: 46, justifyContent: 'center' }}><Text style={{ fontSize: 24 }}>📷</Text></Pressable>
          <TextInput accessibilityLabel="মেসেজ" value={draft} onChangeText={setDraft} multiline maxLength={1000} placeholder="মেসেজ লিখুন"
            style={{ flex: 1, minHeight: 46, maxHeight: 120, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 12, backgroundColor: colors.bg }} />
          <Btn label="পাঠান" onPress={() => void send()} busy={busy} disabled={!draft.trim()} />
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}
