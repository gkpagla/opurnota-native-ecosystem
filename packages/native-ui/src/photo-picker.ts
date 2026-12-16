import * as ImagePicker from 'expo-image-picker';
import { Alert, Linking, Platform } from 'react-native';

export async function pickPhoto(camera: boolean, profile = false): Promise<ImagePicker.ImagePickerAsset | null> {
  try {
    if (camera || Platform.OS === 'ios') {
      const permission = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('ছবির অনুমতি দরকার', 'ফোনের সেটিংসে গিয়ে ক্যামেরা বা ছবির অনুমতি চালু করুন।', [
          { text: 'এখন নয়', style: 'cancel' }, { text: 'সেটিংসে গিয়ে চালু করুন', onPress: () => void Linking.openSettings() },
        ]);
        return null;
      }
    }
    // Android uses its system photo picker; broad library access is unnecessary.
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7, allowsEditing: profile, aspect: [1, 1], base64: profile, exif: false };
    const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    return result.canceled ? null : result.assets[0] ?? null;
  } catch {
    Alert.alert('ছবি নেওয়া যায়নি', 'আবার চেষ্টা করুন অথবা অন্য ছবি বেছে নিন।');
    return null;
  }
}
