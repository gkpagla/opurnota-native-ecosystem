import { useEffect, useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { avatarColor } from './theme';
import type { useAdminCall } from './useAdminCall';
import { CALL_VIOLET, CallBackdrop, HandsetIcon, MuteMicIcon, PulseRings, SpeakerIcon } from '@opurnota/native-ui/src/support/callKit';

type Call = ReturnType<typeof useAdminCall>;
const BG = '#1E0B4B';

const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const t = [Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
  return h ? `${String(h).padStart(2, '0')}:${t}` : t;
};

/** Full-screen calling display (WhatsApp style) for admin -> user calls. Bengali text. */
export function AdminCallScreen({ name, seed, role, call }: { name: string; seed: string; role: string; call: Call }) {
  const [now, setNow] = useState(Date.now());
  const [shown, setShown] = useState(true);
  useEffect(() => { if (call.phase === 'done') setShown(true); }, [call.phase]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const ended = call.phase === 'done';
  const connected = call.phase === 'live' && call.connectedAt !== null;
  const status = ended ? (call.note || 'কল শেষ') : connected ? mmss(now - (call.connectedAt as number))
    : call.phase === 'live' ? 'সংযোগ হচ্ছে…' : 'কল করা হচ্ছে… রিং হচ্ছে';
  const letter = (Array.from(name.trim())[0] ?? '?').toUpperCase();
  const ctl = (label: string, on: boolean, onPress: () => void, icon: React.ReactNode) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={ended} style={{ alignItems: 'center', gap: 8, opacity: ended ? 0.4 : 1 }}>
      <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: on ? '#FFFFFF' : 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' }}>
        {icon}
      </View>
      <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
  return (
    <Modal visible={shown} animationType="slide" statusBarTranslucent onRequestClose={() => { if (!ended) void call.end(); else setShown(false); }}>
      <CallBackdrop style={{ paddingTop: 72, paddingBottom: 48, alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ alignItems: 'center', gap: 10 }}>
          <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 13, letterSpacing: 0.3 }}>অপূর্ণতা সাপোর্ট কল</Text>
          <View style={{ marginTop: 28, width: 148, height: 148, alignItems: 'center', justifyContent: 'center' }}>
            <PulseRings size={148} active={!ended && !connected} />
            <View style={{ width: 148, height: 148, borderRadius: 74, borderWidth: 4, borderColor: connected ? '#22C55E' : 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 132, height: 132, borderRadius: 66, backgroundColor: avatarColor(seed), alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#FFFFFF', fontSize: 56, fontWeight: '800' }}>{letter}</Text>
            </View>
            </View>
          </View>
          <Text style={{ marginTop: 18, color: '#FFFFFF', fontSize: 28, fontWeight: '800' }} numberOfLines={1}>{name}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 14 }}>{role}</Text>
          <Text style={{ marginTop: 10, color: ended ? '#FDBA74' : connected ? '#86EFAC' : 'rgba(255,255,255,0.9)', fontSize: connected ? 24 : 16, fontWeight: connected ? '700' : '500', textAlign: 'center', paddingHorizontal: 24 }}>{status}</Text>
        </View>
        <View style={{ width: '100%', paddingHorizontal: 36, gap: 36 }}>
          {!ended && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
              {ctl(call.muted ? 'মাইক বন্ধ' : 'মিউট', call.muted, call.toggleMute, <MuteMicIcon size={26} muted={call.muted} color={call.muted ? BG : '#FFFFFF'} />)}
              {ctl('স্পিকার', call.speaker, call.toggleSpeaker, <SpeakerIcon size={26} color={call.speaker ? BG : '#FFFFFF'} />)}
            </View>
          )}
          <View style={{ alignItems: 'center' }}>
            {ended ? (
              <Pressable accessibilityRole="button" accessibilityLabel="বন্ধ করুন" onPress={() => setShown(false)}
                style={{ paddingHorizontal: 40, height: 52, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 16 }}>বন্ধ করুন</Text>
              </Pressable>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel="কল শেষ" onPress={() => void call.end()}
                style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: '#E11D48', alignItems: 'center', justifyContent: 'center' }}>
                <HandsetIcon size={32} down />
              </Pressable>
            )}
            {!ended && <Text style={{ marginTop: 8, color: 'rgba(255,255,255,0.8)', fontSize: 13 }}>কল শেষ</Text>}
          </View>
        </View>
      </CallBackdrop>
    </Modal>
  );
}
