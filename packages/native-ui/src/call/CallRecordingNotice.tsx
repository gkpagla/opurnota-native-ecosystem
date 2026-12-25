import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useSignedIn } from '../auth';

/**
 * Admin-controlled call recording notice. Dormant unless EXPO_PUBLIC_CALL_RECORDER_URL is set AND the admin switch is On
 * AND the admin notice text is not empty. Shows the admin's exact text, confirms to the server that this person saw it,
 * then asks the recorder to start (the server starts only when BOTH people confirmed). No text is hardcoded here.
 */
const RECORDER = (process.env.EXPO_PUBLIC_CALL_RECORDER_URL ?? '').replace(/\/+$/, '');

export function CallRecordingNotice({ callId }: { callId: string }) {
  const { supabase } = useSignedIn();
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!RECORDER) return;
    let stopped = false;
    const post = async (path: string) => {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return null;
      const r = await fetch(`${RECORDER}${path}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ callId }),
      }).catch(() => null);
      return r?.ok ? ((await r.json().catch(() => null)) as { ok?: boolean; reason?: string } | null) : null;
    };
    (async () => {
      const { data } = await supabase.rpc('call_recording_notice');
      const info = data as { enabled?: boolean; notice?: string } | null;
      if (stopped || !info?.enabled || !info.notice) return;
      setNotice(info.notice);
      const { error } = await supabase.rpc('call_recording_ack', { p_call: callId });
      if (error) return;
      // The other person may still be reading: retry until the server accepts or says off.
      for (let i = 0; i < 20 && !stopped; i += 1) {
        const res = await post('/start');
        if (res?.ok || res?.reason === 'off') return;
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    })().catch(() => undefined);
    return () => { stopped = true; if (RECORDER) void post('/stop'); };
  }, [supabase, callId]);

  if (!notice) return null;
  return (
    <View style={{ backgroundColor: 'rgba(0,0,0,0.6)', padding: 8, borderRadius: 8, margin: 8 }}>
      <Text style={{ color: '#FFFFFF', fontSize: 12 }}>{notice}</Text>
    </View>
  );
}
