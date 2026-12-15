import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { identityFromEmail, identityToDisplay } from '@opurnota/shared-core';
import { useAuthConfig } from '../account-guard';
import { useSignedIn } from '../auth';
import { useNav } from '../nav';
import { deletePasskey, listPasskeys, passkeySupported, registerNativePasskey } from '../passkey';
import { biometricReady, disableQuickLogin, enableQuickLogin, quickLoginInfo } from '../quick-login';
import { verifyPin } from '../supabase';
import { Banner, Button, Card, Field, H2, P, Row, Screen } from '../ui';

type PasskeyRow = { id: string; friendly_name?: string; created_at: string };

/** Fingerprint/face quick login and passkeys for this phone. Phone + PIN login always stays. */
export function LoginOptionsScreen() {
  const { supabase, role, config, session } = useSignedIn();
  const nav = useNav();
  const auth = useAuthConfig(supabase, role);
  const email = session?.user.email ?? '';
  const identity = identityFromEmail(email);
  const [biometric, setBiometric] = useState(false);
  const [saved, setSaved] = useState(false);
  const [pin, setPin] = useState('');
  const [keys, setKeys] = useState<PasskeyRow[] | null>(null);
  const [passkeyPin, setPasskeyPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: 'error' | 'success' } | null>(null);
  const passkeyOn = auth.passkey_enabled && passkeySupported();

  const loadKeys = useCallback(async () => setKeys(await listPasskeys(supabase)), [supabase]);
  useEffect(() => {
    void biometricReady().then(setBiometric);
    void quickLoginInfo().then((info) => setSaved(!!info && info.role === role));
  }, [role]);
  useEffect(() => { if (passkeyOn) void loadKeys(); }, [passkeyOn, loadKeys]);

  async function turnOnQuick() {
    setMessage(null);
    if (!identity) return setMessage({ text: "এই অ্যাকাউন্টে আঙুলের ছাপ লগইন চালু করা যায় না।", tone: 'error' });
    setBusy(true);
    try {
      const credentials = await verifyPin(config, email, pin);
      if (!credentials) return setMessage({ text: 'পিন সঠিক নয়।', tone: 'error' });
      await enableQuickLogin(credentials, { display: identityToDisplay(identity), role });
      setSaved(true);
      setPin('');
      setMessage({ text: 'চালু হয়েছে। পরেরবার আঙুলের ছাপ / ফেস দিয়ে লগইন করতে পারবেন।', tone: 'success' });
    } catch {
      setMessage({ text: 'চালু করা যায়নি। ফোনের আঙুলের ছাপ / স্ক্রিন লক চালু আছে কিনা দেখুন।', tone: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function changePasskeys(id?: string) {
    setMessage(null);
    setBusy(true);
    try {
      // Adding a passkey gives lasting access to the account, so the PIN is asked again first
      // (someone holding an unlocked phone must not be able to add their own passkey).
      if (!id && !(await verifyPin(config, email, passkeyPin))) {
        setMessage({ text: 'পাসকি যোগ করতে সঠিক পিন দিন।', tone: 'error' });
        return;
      }
      const ok = id ? await deletePasskey(supabase, id) : (await registerNativePasskey(supabase)).ok;
      if (!id) setPasskeyPin('');
      setMessage(ok ? { text: id ? 'পাসকি সরানো হয়েছে।' : 'পাসকি যোগ হয়েছে।', tone: 'success' } : { text: 'পাসকি পরিবর্তন করা যায়নি।', tone: 'error' });
      await loadKeys();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen title="লগইন অপশন" subtitle="ফোন নম্বর ও পিন সবসময় কাজ করবে" onBack={() => nav.back()}>
      {message && <Banner text={message.text} tone={message.tone} />}
      <Card>
        <H2>আঙুলের ছাপ / ফেস দিয়ে লগইন</H2>
        {!auth.biometric_enabled ? <P soft>এই সুবিধা এখন বন্ধ আছে।</P>
          : !biometric ? <P soft>এই ফোনে আঙুলের ছাপ বা ফেস লক সেট করা নেই। ফোনের Settings থেকে চালু করুন।</P>
          : saved ? (
            <View style={{ gap: 10 }}>
              <P>চালু আছে। আপনার পিন এই ফোনের নিরাপদ অংশে (Keystore) রাখা আছে, সার্ভারে নতুন কিছু যায়নি।</P>
              <Button label="বন্ধ করুন" variant="outline" disabled={busy}
                onPress={() => void disableQuickLogin().then(() => { setSaved(false); setMessage({ text: 'বন্ধ হয়েছে।', tone: 'success' }); })} />
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <P soft>চালু করতে একবার আপনার পিন দিন।</P>
              <Field label="পিন (৬ ডিজিট)" value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, ''))} keyboardType="number-pad"
                placeholder="••••••" maxLength={6} secureToggle />
              <Button label="চালু করুন" onPress={() => void turnOnQuick()} busy={busy} />
            </View>
          )}
      </Card>
      {passkeyOn && (
        <Card>
          <H2>পাসকি</H2>
          <P soft>পাসকি দিয়ে পিন ছাড়াই আঙুলের ছাপ / ফেস / স্ক্রিন লক দিয়ে লগইন হয়। ওয়েবসাইটের পাসকিও এখানে দেখাবে।</P>
          {keys?.map((key) => (
            <View key={key.id} style={{ gap: 6 }}>
              <Row left={key.friendly_name || 'পাসকি'} sub={new Date(key.created_at).toLocaleDateString('bn-BD')} />
              <Button label="সরান" variant="danger" disabled={busy} onPress={() => void changePasskeys(key.id)} />
            </View>
          ))}
          <Field label="পিন (৬ ডিজিট)" value={passkeyPin} onChangeText={(v) => setPasskeyPin(v.replace(/\D/g, ''))} keyboardType="number-pad"
            placeholder="••••••" maxLength={6} secureToggle />
          <Button label="পাসকি যোগ করুন" onPress={() => void changePasskeys()} busy={busy} />
        </Card>
      )}
    </Screen>
  );
}
