import AsyncStorage from '@react-native-async-storage/async-storage';
import { Appearance } from 'react-native';

const KEY = 'opurnota:appearance:v1';
export type AppearanceChoice = 'light' | 'dark';

export async function restoreAppearance() {
  try {
    const value = await AsyncStorage.getItem(KEY);
    if (value === 'light' || value === 'dark') Appearance.setColorScheme(value);
  } catch { /* System appearance remains available. */ }
}

export async function saveAppearance(value: AppearanceChoice) {
  Appearance.setColorScheme(value);
  await AsyncStorage.setItem(KEY, value);
}

