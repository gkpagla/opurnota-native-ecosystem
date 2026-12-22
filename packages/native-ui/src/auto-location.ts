import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { Alert } from 'react-native';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Approximate (about 1 km) location, foreground only, never during a call. First time: a short Bangla
 * explanation, then the Android Allow prompt (asked once only). After Allow it refreshes about daily.
 * Without Allow nothing is taken. Any error (for example the table not yet open to this role) is silent.
 */
export async function autoShareLocation(supabase: SupabaseClient, userId: string): Promise<void> {
  try {
    const { data } = await supabase.from('listener_work_location').select('shared_at').eq('user_id', userId).maybeSingle();
    const at = data ? new Date((data as { shared_at: string }).shared_at).getTime() : 0;
    if (Date.now() - at < 20 * 3600 * 1000) return;
    let perm = await Location.getForegroundPermissionsAsync();
    if (perm.status !== 'granted') {
      const key = 'loc_explained_' + userId;
      if (!perm.canAskAgain || (await AsyncStorage.getItem(key))) return;
      await AsyncStorage.setItem(key, '1');
      const ok = await new Promise<boolean>((resolve) => Alert.alert(
        'আনুমানিক লোকেশন',
        'নিরাপত্তা ও সেবার জন্য আপনার আনুমানিক লোকেশন (প্রায় ১ কিমি) নেওয়া হবে। শুধু অ্যাডমিন এটি দেখবেন। পরের ধাপে Allow দিন। না দিলেও অ্যাপ চলবে।',
        [{ text: 'পরে', style: 'cancel', onPress: () => resolve(false) }, { text: 'ঠিক আছে', onPress: () => resolve(true) }],
        { cancelable: false },
      ));
      if (!ok) return;
      perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') return;
    }
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
    await supabase.from('listener_work_location').upsert({
      user_id: userId,
      latitude: Math.round(pos.coords.latitude * 100) / 100,
      longitude: Math.round(pos.coords.longitude * 100) / 100,
      shared_at: new Date().toISOString(),
    });
  } catch { /* silent */ }
}
