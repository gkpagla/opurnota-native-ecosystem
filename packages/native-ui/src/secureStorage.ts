import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { presenceStorage } from '@opurnota/call-native';

/**
 * Supabase auth storage backed by the Android Keystore (expo-secure-store).
 * SecureStore values should stay small, so long session JSON is split into chunks.
 * A session left in plain AsyncStorage by an older build is moved over once and deleted.
 */
const CHUNK = 1800;
const safeKey = (key: string) => key.replace(/[^A-Za-z0-9._-]/g, '_');
const countKey = (key: string) => `${safeKey(key)}.n`;
const partKey = (key: string, i: number) => `${safeKey(key)}.${i}`;

async function removeChunks(key: string) {
  const n = Number(await SecureStore.getItemAsync(countKey(key))) || 0;
  for (let i = 0; i < n; i++) await SecureStore.deleteItemAsync(partKey(key, i));
  await SecureStore.deleteItemAsync(countKey(key));
}

export const secureAuthStorage = {
  async getItem(key: string): Promise<string | null> {
    if (presenceStorage) {
      const current = await presenceStorage.getItem(key);
      if (current !== null) return current;
    }
    const n = Number(await SecureStore.getItemAsync(countKey(key)));
    if (n > 0) {
      const parts: string[] = [];
      for (let i = 0; i < n; i++) {
        const part = await SecureStore.getItemAsync(partKey(key, i));
        if (part === null) return null;
        parts.push(part);
      }
      const value = parts.join('');
      if (presenceStorage) {
        await presenceStorage.setItem(key, value);
        await removeChunks(key);
      }
      return value;
    }
    const legacy = await AsyncStorage.getItem(key);
    if (legacy !== null) {
      await secureAuthStorage.setItem(key, legacy);
      await AsyncStorage.removeItem(key);
    }
    return legacy;
  },
  async setItem(key: string, value: string): Promise<void> {
    if (presenceStorage) {
      await presenceStorage.setItem(key, value);
      await removeChunks(key);
      await AsyncStorage.removeItem(key);
      return;
    }
    await removeChunks(key);
    const n = Math.max(1, Math.ceil(value.length / CHUNK));
    for (let i = 0; i < n; i++) await SecureStore.setItemAsync(partKey(key, i), value.slice(i * CHUNK, (i + 1) * CHUNK));
    await SecureStore.setItemAsync(countKey(key), String(n));
  },
  async removeItem(key: string): Promise<void> {
    if (presenceStorage) await presenceStorage.removeItem(key);
    await removeChunks(key);
    await AsyncStorage.removeItem(key);
  },
};
