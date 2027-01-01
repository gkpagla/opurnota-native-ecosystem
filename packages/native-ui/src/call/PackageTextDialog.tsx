import { Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { colors } from '../theme';

export function PackageTextDialog({ title, details, text, onClose, onAccept }: {
  title: string; details: string; text: string; onClose: () => void; onAccept?: () => void;
}) {
  const { height } = useWindowDimensions();
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 16, backgroundColor: 'rgba(0,0,0,0.65)' }}>
        <View accessibilityViewIsModal style={{ width: '100%', maxWidth: 480, maxHeight: '90%', alignSelf: 'center',
          backgroundColor: colors.deep, borderColor: '#F5C451', borderWidth: 1, borderRadius: 18, padding: 16, gap: 12 }}>
          <Text accessibilityRole="header" style={{ color: '#F8FAFC', fontSize: 18, fontWeight: '800' }}>{title}</Text>
          <Text style={{ color: '#F5C451', fontSize: 13 }}>{details}</Text>
          <ScrollView testID="package-dialog-text" style={{ flexGrow: 0, flexShrink: 1, maxHeight: Math.max(80, Math.floor(height * 0.48)) }} keyboardShouldPersistTaps="handled">
            <Text style={{ color: '#F8FAFC', fontSize: 14, lineHeight: 23 }}>{text}</Text>
          </ScrollView>
          {onAccept && <Pressable accessibilityRole="button" onPress={onAccept}
            style={{ backgroundColor: '#F5C451', padding: 12, borderRadius: 12 }}>
            <Text style={{ color: '#132027', textAlign: 'center', fontWeight: '800' }}>রাজি আছি, চালু করুন</Text>
          </Pressable>}
          <Pressable accessibilityRole="button" onPress={onClose} style={{ padding: 8 }}>
            <Text style={{ color: '#F8FAFC', textAlign: 'center' }}>{onAccept ? 'বাতিল' : 'বন্ধ করুন'}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
