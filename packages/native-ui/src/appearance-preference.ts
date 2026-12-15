import AsyncStorage from '@react-native-async-storage/async-storage';
import { Appearance } from 'react-native';

const KEY = 'opurnota:appearance:v1';
export type AppearanceChoice = 'light' | 'dark';

export async function restoreAppearance() {
  try {
    const value = await AsyncStorage.getItem(KEY);
    Appearance.setColorScheme(value === 'light' ? 'light' : 'dark'); // dark navy is the brand default
  } catch { Appearance.setColorScheme('dark'); }
}

export async function saveAppearance(value: AppearanceChoice) {
  Appearance.setColorScheme(value);
  await AsyncStorage.setItem(KEY, value);
}
