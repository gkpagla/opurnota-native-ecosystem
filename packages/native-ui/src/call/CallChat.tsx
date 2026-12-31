import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSignedIn } from '../auth';
import { count, taka } from '../format';

type Msg = { id: string; sender_id: string; body: string; created_at: string };
/** What the server says about the price of a message in this call (null = free, e.g. booking chat). */
type Info = { chargeOn: boolean; role?: 'a' | 'b'; pricePaisa?: number; freeLeft?: number; giftLeft?: number };

function priceText(i: Info | null): string {
  if (!i?.chargeOn) return '';
  if (i.role === 'b' && i.giftLeft !== undefined) {
    const counts = `ফ্রি বার্তা: ${count(i.freeLeft ?? 0)}টি · উপহার বার্তা: ${count(i.giftLeft)}টি`;
    return (i.freeLeft ?? 0) > 0 || i.giftLeft > 0 ? counts : `${counts} · প্রতি মেসেজ ${taka(i.pricePaisa ?? 100)}`;
  }
  if (i.role === 'b' && (i.freeLeft ?? 0) > 0) return `আজ ফ্রি বাকি ${count(i.freeLeft ?? 0)}টি`;
  return `প্রতি মেসেজ ${taka(i.pricePaisa ?? 100)}`;
}

/** Free chat over a video call: round button + transparent box. Messages live only while the call is on. */
export function VideoCallChat({ callKey, myId }: { callKey: string; myId: string }) {
  const { supabase } = useSignedIn();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [unseen, setUnseen] = useState(0);
  const [info, setInfo] = useState<Info | null>(null);
  const last = useRef<string | null>(null);
  const openRef = useRef(false);
  openRef.current = open;

  const poll = useCallback(async () => {
    const { data } = await supabase.rpc('call_chat_list', { p_call: callKey, p_after: last.current });
    const rows = (data as Msg[] | null) ?? [];
    if (!rows.length) return;
    last.current = rows[rows.length - 1]!.created_at;
    setMsgs((m) => [...m, ...rows.filter((r) => !m.some((x) => x.id === r.id))]);
    if (!openRef.current) {
      const incoming = rows.filter((r) => r.sender_id !== myId).length;
      if (incoming > 0) setOpen(true);  // new message from the other person: open the box so it is seen
    }
  }, [supabase, callKey, myId]);

  const loadInfo = useCallback(async () => {
    try {
      const { data } = await supabase.rpc('call_chat_info', { p_call: callKey });
      if (data && typeof data === 'object') setInfo(data as Info);
    } catch { /* price line simply stays hidden */ }
  }, [supabase, callKey]);
  useEffect(() => { void loadInfo(); }, [loadInfo]);

  useEffect(() => {
    last.current = null; setMsgs([]);
    void poll();
    const t = setInterval(() => void poll(), 2500);
    return () => clearInterval(t);
  }, [poll]);

  async function send() {
    const body = text.trim();
    if (!body) return;
    setNote('');
    let cur = info;
    if (!cur) { const { data: i } = await supabase.rpc('call_chat_info', { p_call: callKey }); if (i && typeof i === 'object') { cur = i as Info; setInfo(cur); } }
    const id = 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
    // p_price_seen: the price line above the box was shown to this person (needed before the server charges).
    const { data, error } = await supabase.rpc('call_chat_send', { p_call: callKey, p_client_id: id, p_body: body, p_price_seen: cur !== null });
    const r = data as { ok: boolean; error?: string; free?: boolean; freeLeft?: number } | null;
    const msg = error?.message ?? '';
    if (error || !r) {
      setNote(/chat_suspended/.test(msg) ? 'আপনার চ্যাট সাময়িক বন্ধ আছে।' : /too_long/.test(msg) ? 'মেসেজ অনেক বড়।'
        : /low_balance/.test(msg) ? 'ব্যালেন্স কম। মেসেজ যায়নি, সেশন চলছে।' : /app_update_needed/.test(msg) ? 'মেসেজ পাঠাতে অ্যাপ আপডেট করুন।' : 'পাঠানো যায়নি।');
      void loadInfo();
      return;
    }
    if (!r.ok) { setNote(r.error === 'contact_warning' ? 'নম্বর, লিংক বা অন্য অ্যাপের নাম পাঠানো যাবে না। আবার করলে ৭ দিন চ্যাট বন্ধ।' : 'নিয়ম ভাঙায় ৭ দিন চ্যাট বন্ধ করা হয়েছে।'); return; }
    setText(''); void poll(); void loadInfo();
  }

  if (!open) {
    return (
      <Pressable onPress={() => { setOpen(true); setUnseen(0); }} accessibilityRole="button" accessibilityLabel="চ্যাট"
        style={{ position: 'absolute', left: 12, bottom: 12, minWidth: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 }}>
        <Text style={{ color: '#fff', fontWeight: '800' }}>{unseen > 0 ? `চ্যাট ${unseen}` : 'চ্যাট'}</Text>
      </Pressable>
    );
  }
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ position: 'absolute', left: 8, right: 8, bottom: 8 }}>
      <View style={{ backgroundColor: 'rgba(0,0,0,0.38)', borderRadius: 16, padding: 8, gap: 6 }}>
        <ScrollView style={{ maxHeight: 150 }} ref={(r) => r?.scrollToEnd({ animated: false })}>
          {msgs.slice(-30).map((m) => (
            <Text key={m.id} style={{ color: '#fff', textAlign: m.sender_id === myId ? 'right' : 'left', marginVertical: 2, textShadowColor: '#000', textShadowRadius: 3 }}>{m.body}</Text>
          ))}
        </ScrollView>
        {note ? <Text style={{ color: '#FDE68A', fontSize: 12 }}>{note}</Text> : null}
        {priceText(info) ? <Text style={{ color: '#E2E8F0', fontSize: 12 }}>{priceText(info)}</Text> : null}
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
          <TextInput value={text} onChangeText={setText} placeholder="লিখুন…" placeholderTextColor="#ddd" onSubmitEditing={() => void send()}
            style={{ flex: 1, color: '#fff', backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 }} />
          <Pressable onPress={() => void send()}><Text style={{ color: '#fff', fontWeight: '800', padding: 8 }}>পাঠান</Text></Pressable>
          <Pressable onPress={() => setOpen(false)}><Text style={{ color: '#fff', padding: 8 }}>✕</Text></Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
