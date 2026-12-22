import * as Location from 'expo-location';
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
    const perm = await Location.getForegroundPermissionsAsync();
    // Permission is asked on the login permission page (LoginPermissions); here nothing is ever prompted.
    if (perm.status !== 'granted') return;
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
    await supabase.from('listener_work_location').upsert({
      user_id: userId,
      latitude: Math.round(pos.coords.latitude * 100) / 100,
      longitude: Math.round(pos.coords.longitude * 100) / 100,
      shared_at: new Date().toISOString(),
    });
  } catch { /* silent */ }
}
