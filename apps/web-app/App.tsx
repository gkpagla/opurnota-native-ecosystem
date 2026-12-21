import { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { readNativeConfig } from '../../packages/native-ui/src/config';
import { getSupabase } from '../../packages/native-ui/src/supabase';
import GuestApp from '../guest-app/App';
import ListenerApp from '../listener-app/App';
import { WebPush } from './src/WebPush';

const ROLE_KEY = 'opurnota.web.role';
type Role = 'a' | 'b';

const readStoredRole = (): Role => {
  // Invite links look like /login?ref=...&role=b
  const wanted = new URLSearchParams(window.location.search).get('role');
  if (wanted === 'a' || wanted === 'b') return wanted;
  try { return window.localStorage.getItem(ROLE_KEY) === 'b' ? 'b' : 'a'; } catch { return 'a'; }
};
const storeRole = (role: Role) => { try { window.localStorage.setItem(ROLE_KEY, role); } catch { /* storage blocked */ } };

/**
 * Web entry. The website has one login for everyone (the account decides Guest or Listener), while the APKs
 * are two apps. So: signed-in people go straight to the app their account belongs to; signed-out people see
 * a small Guest / Listener switch on top of the normal login + registration screens.
 */
export default function App() {
  const [role, setRole] = useState<Role>(readStoredRole);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const config = useMemo(() => readNativeConfig('a', '1.0.0'), []);

  useEffect(() => {
    if (!config.ok) { setSignedIn(false); return; }
    const supabase = getSupabase(config.config);
    let alive = true;
    const follow = async (userId: string | null) => {
      if (!userId) { if (alive) setSignedIn(false); return; }
      const { data } = await supabase.from('profiles').select('role').eq('id', userId).maybeSingle();
      if (!alive) return;
      const next = data?.role === 'b' ? 'b' : data?.role === 'a' ? 'a' : null;
      if (next) { storeRole(next); setRole(next); }
      setSignedIn(true);
    };
    void supabase.auth.getSession().then(({ data }) => follow(data.session?.user.id ?? null)).catch(() => alive && setSignedIn(false));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      // Defer: Supabase calls must not run inside its own auth callback.
      setTimeout(() => { void follow(session?.user.id ?? null); }, 0);
    });
    return () => { alive = false; subscription.unsubscribe(); };
  }, [config]);

  if (signedIn === null) return <View style={{ flex: 1, backgroundColor: '#EEF6F4' }} />;
  const Active = role === 'b' ? ListenerApp : GuestApp;
  return (
    <View style={{ flex: 1 }}>
      {signedIn && config.ok ? <WebPush supabase={getSupabase(config.config)} role={role} /> : null}
      {!signedIn ? <RoleSwitch role={role} onChange={(r) => { storeRole(r); setRole(r); }} /> : null}
      {/* Remount when the role changes so each app starts clean. */}
      <View style={{ flex: 1 }} key={role}><Active /></View>
    </View>
  );
}

function RoleSwitch({ role, onChange }: { role: Role; onChange: (r: Role) => void }) {
  if (Platform.OS !== 'web') return null;
  return (
    <View style={styles.bar}>
      {([['a', 'অতিথি'], ['b', 'শ্রোতা']] as const).map(([r, label]) => (
        <Pressable key={r} onPress={() => onChange(r)} style={[styles.pill, role === r && styles.pillOn]}>
          <Text style={[styles.text, role === r && styles.textOn]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', justifyContent: 'center', gap: 8, paddingVertical: 8, backgroundColor: '#EEF6F4' },
  pill: { paddingHorizontal: 18, paddingVertical: 7, borderRadius: 20, borderWidth: 1, borderColor: '#0E8679' },
  pillOn: { backgroundColor: '#0E8679' },
  text: { color: '#0E8679', fontWeight: '600' },
  textOn: { color: '#fff' },
});
