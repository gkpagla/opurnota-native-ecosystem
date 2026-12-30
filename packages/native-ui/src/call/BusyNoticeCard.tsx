import { useEffect } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';

/** Guest: nobody can take the session now. Centred popup with one "ঠিক আছে" button; closes by itself after 10 seconds. */
export function BusyNoticeCard({ busyNotice, onClose }: { busyNotice: { text: string } | null; onClose: () => void }) {
  useEffect(() => {
    if (!busyNotice) return;
    const t = setTimeout(onClose, 10000);
    return () => clearTimeout(t);
  }, [busyNotice, onClose]);
  if (!busyNotice) return null;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <View accessibilityRole="alert" style={{ backgroundColor: '#FFFFFF', borderRadius: 20, padding: 22, gap: 18, width: '100%', maxWidth: 360 }}>
          <Text style={{ color: '#1F2937', fontSize: 16, fontWeight: '700', lineHeight: 24, textAlign: 'center' }}>{busyNotice.text}</Text>
          <Pressable accessibilityRole="button" onPress={onClose} style={{ backgroundColor: '#0E8679', borderRadius: 14, paddingVertical: 13, alignItems: 'center' }}>
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>ঠিক আছে</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
