import { Pressable, Text, View } from 'react-native';

/** Guest: nobody can take the session now. Text from the server's online list; optional one-tap audio button. */
export function BusyNoticeCard({ busyNotice, busy, onAudio }: { busyNotice: { text: string; offerAudio: boolean } | null; busy: boolean; onAudio: () => void }) {
  if (!busyNotice) return null;
  return (
    <View accessibilityRole="alert" style={{ backgroundColor: '#FFF7ED', borderColor: '#F97316', borderWidth: 1.5, borderRadius: 16, padding: 14, gap: 10 }}>
      <Text style={{ color: '#7C2D12', fontSize: 14.5, fontWeight: '700', lineHeight: 21, textAlign: 'center' }}>{busyNotice.text}</Text>
      {busyNotice.offerAudio ? (
        <Pressable accessibilityRole="button" disabled={busy} onPress={onAudio} style={{ backgroundColor: '#0E8679', borderRadius: 14, paddingVertical: 12, alignItems: 'center', opacity: busy ? 0.55 : 1 }}>
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>অডিও সেশন শুরু করুন</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
