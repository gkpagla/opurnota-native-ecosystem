import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Linking, Modal, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { randomUUID } from 'expo-crypto';
import { useAdmin } from './session';
import { supabase } from './supabase';
import { colors } from './theme';
import { BackIcon, CameraIcon, CheckIcon, CloseIcon, ImageIcon, PhoneIcon, SendIcon, TakaIcon } from './icons';
import { clockTime, dayKey, dayLabel } from './time';
import { Avatar, Note, roleLabel } from './ui';
import { useKeyboardLift } from './keyboard';
import { useAdminCall } from './useAdminCall';
import { deleteKeys, signKeys, uploadPicked } from './chatMedia';

type Msg = { id: string; side: 'user' | 'admin' | 'system'; admin_name: string | null; kind: string; body: string; created_at: string; attachment_path: string | null; seen_at?: string | null;
  media_kind?: 'image' | 'video' | null; media_key?: string | null; media_thumb?: string | null; msg_seen_at?: string | null };

function PhotoViewer({ url, onClose }: { url: string; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const [zoom, setZoom] = useState(false);
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }} maximumZoomScale={3} minimumZoomScale={1}>
          <ScrollView horizontal contentContainerStyle={{ flexGrow: 1, alignItems: 'center' }} showsHorizontalScrollIndicator={false}>
            <Pressable onPress={() => setZoom((z) => !z)} accessibilityLabel="ছবি বড়/ছোট করুন">
              <Image source={{ uri: url }} resizeMode="contain" style={{ width: zoom ? width * 2.5 : width, height: zoom ? height * 2.5 : height }} />
            </Pressable>
          </ScrollView>
        </ScrollView>
        <Pressable accessibilityRole="button" accessibilityLabel="বন্ধ করুন" onPress={onClose}
          style={{ position: 'absolute', top: 40, right: 16, width: 44, height: 44, borderRadius: 22, backgroundColor: '#0009', alignItems: 'center', justifyContent: 'center' }}>
          <CloseIcon color="#fff" />
        </Pressable>
      </View>
    </Modal>
  );
}

function Photo({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    void supabase.storage.from('support-photos').createSignedUrl(path, 3600).then(({ data }) => setUrl(data?.signedUrl ?? null));
  }, [path]);
  const [ratio, setRatio] = useState(1);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (url) Image.getSize(url, (w, h) => { if (w > 0 && h > 0) setRatio(w / h); }, () => undefined); }, [url]);
  if (!url) return <ActivityIndicator />;
  const w = 240;
  const h = Math.min(w / ratio, 420);
  return (
    <>
      <Pressable accessibilityRole="imagebutton" accessibilityLabel="ছবি বড় করে দেখুন" onPress={() => setOpen(true)}>
        <Image source={{ uri: url }} style={{ width: w, height: h, borderRadius: 12 }} resizeMode="contain" />
      </Pressable>
      {open ? <PhotoViewer url={url} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** Private photo/video sent through the media Worker (R2). Photo opens big; video opens in the phone's own player. */
function MediaBox({ m }: { m: Msg }) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [bad, setBad] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    const keys = [m.media_key, m.media_thumb].filter((k): k is string => !!k);
    void signKeys(keys).then((u) => { if (alive) setUrls(u); }).catch(() => { if (alive) setBad(true); });
    return () => { alive = false; };
  }, [m.media_key, m.media_thumb]);
  const main = m.media_key ? urls[m.media_key] : undefined;
  const thumb = m.media_thumb ? urls[m.media_thumb] : undefined;
  if (bad) return <Text style={{ padding: 8, color: colors.muted }}>{m.media_kind === 'video' ? 'ভিডিও' : 'ছবি'} খোলা যায়নি।</Text>;
  if (!main) return <View style={{ width: 200, height: 140, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator /></View>;
  if (m.media_kind === 'image') {
    return (
      <>
        <Pressable accessibilityRole="imagebutton" accessibilityLabel="ছবি বড় করে দেখুন" onPress={() => setOpen(true)}>
          <Image source={{ uri: main }} style={{ width: 240, height: 240, borderRadius: 12 }} resizeMode="cover" />
        </Pressable>
        {open ? <PhotoViewer url={main} onClose={() => setOpen(false)} /> : null}
      </>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="ভিডিও চালান" onPress={() => void Linking.openURL(main)}
      style={{ width: 240, height: 160, borderRadius: 12, backgroundColor: '#0B1F24', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {thumb ? <Image source={{ uri: thumb }} style={{ position: 'absolute', width: 240, height: 160 }} resizeMode="cover" /> : null}
      <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: '#000A', alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ marginLeft: 5, borderTopWidth: 11, borderBottomWidth: 11, borderLeftWidth: 18, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: '#fff' }} />
      </View>
    </Pressable>
  );
}

const KIND_TITLE: Record<string, string> = { payment: 'টাকার রিকোয়েস্ট', withdrawal: 'উত্তোলনের রিকোয়েস্ট', report: 'রিপোর্ট' };

function CallBar({ phase, onEnd }: { phase: 'ringing' | 'live'; onEnd: () => void }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (phase !== 'live') { setSeconds(0); return; }
    const t = setInterval(() => setSeconds((v) => v + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: phase === 'live' ? colors.brandDark : colors.brand }}>
      <PhoneIcon color={colors.white} size={18} />
      <Text style={{ flex: 1, color: colors.white, fontWeight: '700' }}>{phase === 'live' ? `কল চলছে · ${mm}:${ss}` : 'রিং হচ্ছে…'}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={phase === 'live' ? 'কল শেষ করুন' : 'কল বাতিল'} onPress={onEnd}
        style={{ backgroundColor: '#DC2626', borderRadius: 18, paddingHorizontal: 16, minHeight: 36, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: colors.white, fontWeight: '800' }}>{phase === 'live' ? 'শেষ করুন' : 'বাতিল'}</Text>
      </Pressable>
    </View>
  );
}

export function Chat({ userId, name, role, onBack }: { userId: string; name: string; role?: string; onBack: () => void }) {
  const { can } = useAdmin();
  const insets = useSafeAreaInsets();
  const kb = useKeyboardLift();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [older, setOlder] = useState(false);
  const allowPayment = role === 'a' && can('payouts.manage');
  const [payMinutes, setPayMinutes] = useState<number | null>(null);
  const call = useAdminCall(userId);
  const lastRead = useRef('');
  const currentUser = useRef(userId);
  currentUser.current = userId;
  const [sheet, setSheet] = useState<Msg | null>(null);
  const [progress, setProgress] = useState<number | null>(null);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('admin_app_thread', { p_user: userId, p_before: null });
    if (e) { setError('চ্যাট লোড হয়নি।'); return; }
    const latest = (data ?? []) as Msg[];
    // Media + exact "seen" time per message live in the table itself (SQL 93). Failure here only hides these extras.
    const { data: extra } = await supabase.from('support_messages').select('id, media_kind, media_key, media_thumb, seen_at')
      .eq('user_id', userId).order('created_at', { ascending: false }).limit(100);
    const ex = new Map(((extra ?? []) as Array<{ id: string; media_kind: 'image' | 'video' | null; media_key: string | null; media_thumb: string | null; seen_at: string | null }>).map((x) => [x.id, x]));
    latest.forEach((m) => { const x = ex.get(m.id); if (x) { m.media_kind = x.media_kind; m.media_key = x.media_key; m.media_thumb = x.media_thumb; m.msg_seen_at = x.seen_at; } });
    if (currentUser.current !== userId) return; // late answer for a previous chat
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
    const { error: e } = !allowPayment || payMinutes === null
      ? await supabase.rpc('send_support_message', { p_user_id: userId, p_body: body, p_kind: 'message' })
      : await supabase.rpc('admin_send_temporary_payment_message', { p_user_id: userId, p_body: body, p_minutes: payMinutes });
    setBusy(false);
    if (e) { setError('মেসেজ পাঠানো যায়নি।'); return; }
    setDraft(''); setPayMinutes(null); await load();
  }

  async function sendMedia(kind: 'image' | 'video', camera: boolean) {
    if (busy) return;
    setError('');
    try {
      if (camera) {
        const p = await ImagePicker.requestCameraPermissionsAsync();
        if (!p.granted) { setError('ক্যামেরার অনুমতি দিন।'); return; }
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: [kind === 'video' ? 'videos' : 'images'], quality: 0.85, exif: false };
      const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      const asset = result.canceled ? null : result.assets[0];
      if (!asset) return;
      setBusy(true); setProgress(0);
      const up = await uploadPicked(asset.uri, kind, setProgress);
      const id = randomUUID();
      const { error: e } = await supabase.rpc('admin_send_support_media', {
        p_id: id, p_user_id: userId, p_body: draft.trim() || null, p_media_kind: up.kind, p_media_key: up.key, p_media_thumb: up.thumb,
        p_media_w: asset.width ?? null, p_media_h: asset.height ?? null,
      });
      if (e) throw e;
      setDraft('');
      await load();
    } catch (err) {
      setError(err instanceof Error && err.message === 'cap' ? 'ফাইলের জায়গা শেষ (৯ GB)। পুরনো ফাইল ৭ দিনে মুছে যায়।' : kind === 'video' ? 'ভিডিও পাঠানো যায়নি।' : 'ছবি পাঠানো যায়নি।');
    } finally {
      setBusy(false); setProgress(null);
    }
  }

  async function deleteMessage(m: Msg) {
    setSheet(null);
    const { data, error: e } = await supabase.rpc('admin_support_delete_message', { p_user: userId, p_message: m.id });
    if (e) { setError('মেসেজ মুছতে পারেনি।'); return; }
    setMsgs((prev) => prev.filter((x) => x.id !== m.id));
    void deleteKeys(Array.isArray(data) ? (data as string[]) : []).catch(() => undefined);
  }

  const inCall = call.phase === 'ringing' || call.phase === 'live';
  return (
    // The window does not shrink when the keyboard opens (edge-to-edge), so the whole chat is lifted by the keyboard height.
    // Under the Android navigation bar only while the keyboard is closed.
    <View ref={kb.ref} collapsable={false} style={{ flex: 1 }}>
    <View style={{ flex: 1, paddingBottom: kb.lift > 0 ? kb.lift : insets.bottom }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, paddingVertical: 8, borderBottomWidth: 1, borderColor: colors.border, backgroundColor: colors.white }}>
        <Pressable accessibilityRole="button" accessibilityLabel="পেছনে" onPress={onBack} hitSlop={10} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
          <BackIcon color={colors.brandDark} />
        </Pressable>
        <Avatar name={name} seed={userId} size={40} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: '800', fontSize: 16, color: colors.text }} numberOfLines={1}>{name}</Text>
          {role ? <Text style={{ fontSize: 12, color: colors.muted }}>{roleLabel(role)}</Text> : null}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="কল করুন" disabled={inCall} onPress={() => void call.start()}
          style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: inCall ? colors.border : colors.brand, alignItems: 'center', justifyContent: 'center' }}>
          <PhoneIcon color={colors.white} size={20} />
        </Pressable>
      </View>
      {call.phase === 'ringing' || call.phase === 'live' ? <CallBar phase={call.phase} onEnd={() => void call.end()} /> : null}
      {call.note ? <View style={{ padding: 8 }}><Note text={call.note} /></View> : null}
      {error ? <View style={{ padding: 8 }}><Note tone="error" text={error} /></View> : null}
      {progress !== null ? <View style={{ padding: 8 }}><Note text={`আপলোড হচ্ছে… ${Math.round(progress * 100)}%`} /></View> : null}
      {sheet ? (
        <Modal transparent animationType="fade" onRequestClose={() => setSheet(null)}>
          <Pressable onPress={() => setSheet(null)} style={{ flex: 1, backgroundColor: '#0007', justifyContent: 'flex-end' }}>
            <View style={{ backgroundColor: colors.white, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16, paddingBottom: 16 + insets.bottom, gap: 10 }}>
              <Text numberOfLines={2} style={{ color: colors.muted }}>{sheet.media_kind ? (sheet.media_kind === 'video' ? 'ভিডিও' : 'ছবি') : sheet.body.slice(0, 120)}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="মেসেজ মুছুন" onPress={() => void deleteMessage(sheet)}
                style={{ minHeight: 50, borderRadius: 25, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: colors.white, fontWeight: '800', fontSize: 16 }}>মেসেজ মুছুন</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => setSheet(null)} style={{ minHeight: 46, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: colors.brandDark, fontWeight: '700' }}>বাতিল</Text>
              </Pressable>
            </View>
          </Pressable>
        </Modal>
      ) : null}
      <FlatList inverted data={msgs} keyExtractor={(m) => m.id} contentContainerStyle={{ paddingHorizontal: 10, paddingVertical: 12, gap: 6 }}
        onEndReached={() => { if (older) void loadOlder(); }}
        renderItem={({ item, index }) => {
          const mine = item.side === 'admin';
          const next = msgs[index + 1]; // older message (the list is inverted)
          const newDay = !next || dayKey(next.created_at) !== dayKey(item.created_at);
          const seenAt = mine ? (item.msg_seen_at ?? null) : null;
          const seen = !!seenAt;
          const card = KIND_TITLE[item.kind] !== undefined && !item.attachment_path;
          return (
            <View style={{ gap: 6 }}>
              {newDay ? (
                <View style={{ alignItems: 'center', marginVertical: 8 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.muted, backgroundColor: '#DCEAE7', paddingHorizontal: 12, paddingVertical: 3, borderRadius: 10, overflow: 'hidden' }}>{dayLabel(item.created_at)}</Text>
                </View>
              ) : null}
              <View style={{ alignItems: item.side === 'system' ? 'center' : mine ? 'flex-end' : 'flex-start' }}>
                {card ? (
                  <View style={{ maxWidth: '86%', minWidth: '60%', borderRadius: 16, padding: 12, backgroundColor: '#FFF7ED', borderWidth: 1, borderColor: '#FED7AA', gap: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <TakaIcon color={colors.orange} size={22} />
                      <Text style={{ fontWeight: '800', color: '#9A3412', fontSize: 13 }}>{KIND_TITLE[item.kind]}</Text>
                    </View>
                    <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>{item.body.replace(/^[^:]*:\s*/, '')}</Text>
                    <Text style={{ fontSize: 11, color: colors.muted, textAlign: 'right' }}>{clockTime(item.created_at)}</Text>
                  </View>
                ) : (
                  <Pressable onPress={() => setSheet(item)} accessibilityLabel="মেসেজ অপশন" style={{ maxWidth: '82%', borderRadius: 20, borderBottomRightRadius: mine ? 6 : 20, borderBottomLeftRadius: mine ? 20 : 6,
                    paddingHorizontal: item.attachment_path || item.media_kind ? 4 : 14, paddingVertical: item.attachment_path || item.media_kind ? 4 : 9,
                    backgroundColor: mine ? colors.brand : colors.white, borderWidth: mine ? 0 : 1, borderColor: colors.border, gap: 2 }}>
                    {mine && item.admin_name ? <Text style={{ fontSize: 11, fontWeight: '700', color: '#BFEDE5', paddingHorizontal: item.attachment_path ? 8 : 0, paddingTop: item.attachment_path ? 4 : 0 }}>{item.admin_name}</Text> : null}
                    {item.media_kind && item.media_key ? <MediaBox m={item} /> : item.attachment_path ? <Photo path={item.attachment_path} /> : null}
                    {!item.attachment_path && !(item.media_kind && /^(📷 ছবি|🎬 ভিডিও)$/.test(item.body)) ? <Text style={{ color: mine ? colors.white : colors.text, fontSize: 15.5, lineHeight: 22, paddingHorizontal: item.media_kind ? 8 : 0 }}>{item.body}</Text> : null}
                    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 4, paddingHorizontal: item.attachment_path ? 8 : 0, paddingBottom: item.attachment_path ? 2 : 0 }}>
                      <Text style={{ fontSize: 11, color: mine ? '#CFF1EA' : colors.muted }}>{clockTime(item.created_at)}</Text>
                      {mine ? <CheckIcon size={12} color="#CFF1EA" /> : null}
                    </View>
                  </Pressable>
                )}
                {seen ? <Text style={{ fontSize: 11, color: colors.muted, marginTop: 2 }}>দেখেছে · {clockTime(seenAt as string)}</Text> : null}
              </View>
            </View>
          );
        }} />
      {can('support.manage') && allowPayment ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingTop: 6, backgroundColor: colors.white, borderTopWidth: 1, borderColor: colors.border }}>
          <Pressable accessibilityRole="button" onPress={() => setPayMinutes(payMinutes === null ? 2 : null)}
            style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1.5, borderColor: colors.orange, backgroundColor: payMinutes === null ? colors.white : colors.orange }}>
            <Text style={{ fontWeight: '700', fontSize: 12, color: payMinutes === null ? colors.orange : colors.white }}>অস্থায়ী পেমেন্ট তথ্য</Text>
          </Pressable>
          {payMinutes !== null ? [1, 2, 5].map((m) => (
            <Pressable key={m} accessibilityRole="button" onPress={() => setPayMinutes(m)}
              style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, backgroundColor: payMinutes === m ? colors.brand : colors.bg }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: payMinutes === m ? colors.white : colors.brandDark }}>{m} মিনিট</Text>
            </Pressable>
          )) : null}
        </View>
      ) : null}
      {can('support.manage') ? (
        <View style={{ flexDirection: 'row', gap: 4, paddingHorizontal: 8, paddingTop: 8, paddingBottom: 8, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.white, alignItems: 'flex-end' }}>
          <Pressable accessibilityRole="button" accessibilityLabel="গ্যালারি থেকে ছবি" onPress={() => void sendMedia('image', false)} disabled={busy} hitSlop={4}
            style={{ width: 42, height: 46, alignItems: 'center', justifyContent: 'center' }}><ImageIcon color={colors.brand} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="ক্যামেরায় ছবি তুলুন" onPress={() => void sendMedia('image', true)} disabled={busy} hitSlop={4}
            style={{ width: 42, height: 46, alignItems: 'center', justifyContent: 'center' }}><CameraIcon color={colors.brand} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="ভিডিও পাঠান" onPress={() => void sendMedia('video', false)} disabled={busy} hitSlop={4}
            style={{ width: 42, height: 46, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 22, height: 16, borderRadius: 4, borderWidth: 2, borderColor: colors.brand, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ marginLeft: 2, borderTopWidth: 4, borderBottomWidth: 4, borderLeftWidth: 6, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: colors.brand }} />
            </View>
          </Pressable>
          <TextInput accessibilityLabel="মেসেজ" value={draft} onChangeText={setDraft} multiline placeholder="মেসেজ লিখুন" placeholderTextColor={colors.muted}
            style={{ flex: 1, minHeight: 46, maxHeight: 120, borderRadius: 23, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, backgroundColor: colors.bg, color: colors.text, fontSize: 15.5 }} />
          <Pressable accessibilityRole="button" accessibilityLabel="পাঠান" onPress={() => void send()} disabled={busy || !draft.trim()}
            style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center', opacity: busy || !draft.trim() ? 0.4 : 1 }}>
            {busy ? <ActivityIndicator color={colors.white} /> : <SendIcon color={colors.white} />}
          </Pressable>
        </View>
      ) : null}
    </View>
    </View>
  );
}
