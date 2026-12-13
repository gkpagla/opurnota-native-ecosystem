import { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { PHONE_REGEX, PIN_REGEX } from '@opurnota/shared-core';
import { useApp } from '../auth';
import { useNav } from '../nav';
import { credentialsFor } from '../supabase';
import { colors } from '../theme';
import { Banner, Button, Card, Field, LinkText, P, Screen } from '../ui';

const digits = (value: string) => value.replace(/\D/g, '');
const roleName = (role: 'a' | 'b') => (role === 'a' ? 'অতিথি' : 'শ্রোতা');

function Brand({ subtitle, logo }: { subtitle: string; logo?: number }) {
  return (
    <View style={{ alignItems: 'center', marginTop: 24, marginBottom: 8 }}>
      {logo !== undefined && <Image source={logo} style={{ width: 72, height: 72, borderRadius: 20, marginBottom: 12 }} accessibilityIgnoresInvertColors />}
      <Text style={{ fontSize: 26, fontWeight: '800', color: colors.text }}>অপূর্নতা</Text>
      <P soft>{subtitle}</P>
    </View>
  );
}

function InfoLinks() {
  const nav = useNav();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 20 }}>
      <LinkText label="আমাদের সম্পর্কে" onPress={() => nav.push({ name: 'about' })} />
      <LinkText label="নিরাপত্তা" onPress={() => nav.push({ name: 'safety' })} />
    </View>
  );
}

/** Phone + 6-digit PIN login, identical identity mapping to the live website. */
export function LoginScreen({ logo }: { logo?: number }) {
  const { supabase, role } = useApp();
  const nav = useNav();
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError(null);
    if (!PHONE_REGEX.test(phone)) return setError('সঠিক ১১ ডিজিটের ফোন নম্বর দিন (01 দিয়ে শুরু)');
    if (!PIN_REGEX.test(pin)) return setError('পিন অবশ্যই ৬ ডিজিটের হতে হবে');
    setBusy(true);
    try {
      const { error: authError } = await supabase.auth.signInWithPassword(await credentialsFor(phone, pin));
      if (authError) {
        setError(/invalid login credentials/i.test(authError.message) ? 'ফোন নম্বর বা পিন সঠিক নয়' : authError.message || 'লগইন ব্যর্থ হয়েছে।');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'লগইন ব্যর্থ হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Brand subtitle={role === 'a' ? 'আপনার একাউন্টে লগইন করুন' : 'শ্রোতা একাউন্টে লগইন করুন'} logo={logo} />
      <InfoLinks />
      <Card>
        <Text style={{ fontSize: 16, fontWeight: '700' }}>লগইন</Text>
        <Field label="ফোন নম্বর" value={phone} onChangeText={(v) => setPhone(digits(v))} keyboardType="number-pad"
          autoComplete="tel" placeholder="01712345678" maxLength={11} />
        <Field label="পিন (৬ ডিজিট)" value={pin} onChangeText={(v) => setPin(digits(v))} keyboardType="number-pad"
          autoComplete="current-password" placeholder="••••••" maxLength={6} secureToggle />
        {error && <Banner text={error} />}
        <Button label="লগইন করুন" onPress={() => void submit()} busy={busy} />
        <View style={{ alignItems: 'center', marginTop: 10, gap: 4 }}>
          <LinkText label={`${roleName(role)} হিসেবে রেজিস্ট্রেশন করুন`} onPress={() => nav.push({ name: 'register' })} />
        </View>
      </Card>
    </Screen>
  );
}

/** Registration for this app's role only (Guest app registers guests, Listener app registers listeners). */
export function RegisterScreen() {
  const { supabase, role } = useApp();
  const nav = useNav();
  const [phone, setPhone] = useState('');
  const [nickname, setNickname] = useState('');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const mismatch = confirmPin.length > 0 && pin !== confirmPin;

  async function submit() {
    setError(null);
    if (!PHONE_REGEX.test(phone)) return setError('সঠিক ১১ ডিজিটের ফোন নম্বর দিন (01 দিয়ে শুরু)');
    if (!PIN_REGEX.test(pin)) return setError('পিন অবশ্যই ৬ ডিজিটের হতে হবে');
    if (pin !== confirmPin) return setError('দুটি পিন একই নয়');
    if (nickname.trim().length < 2) return setError('ডাকনাম কমপক্ষে ২ অক্ষরের হতে হবে');
    if (!consent) return setError('রেজিস্ট্রেশনের জন্য বয়স ১৮+ এবং নিরাপত্তা নির্দেশনা মেনে চলার সম্মতি দিন।');
    setBusy(true);
    try {
      const { email, password } = await credentialsFor(phone, pin);
      const { data, error: authError } = await supabase.auth.signUp({
        email, password, options: { data: { phone, role, nickname: nickname.trim() } },
      });
      if (authError) {
        setError(authError.message.toLowerCase().includes('already') ? 'এই ফোন নম্বরে একটি একাউন্ট আছে, লগইন করুন' : authError.message || 'রেজিস্ট্রেশন ব্যর্থ হয়েছে।');
      } else if (!data.session) {
        setError('অ্যাকাউন্ট তৈরি হয়নি। কিছুক্ষণ পর আবার চেষ্টা করুন বা সাপোর্টে জানান।');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'রেজিস্ট্রেশন ব্যর্থ হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen title={`${roleName(role)} হিসেবে রেজিস্ট্রেশন`} subtitle="অপূর্নতায় স্বাগতম" onBack={() => nav.back()}>
      <InfoLinks />
      <Card>
        <Field label="ফোন নম্বর" value={phone} onChangeText={(v) => setPhone(digits(v))} keyboardType="number-pad" placeholder="01712345678" maxLength={11} />
        <Field label="ডাকনাম" value={nickname} onChangeText={setNickname} placeholder="যেমন: রাহাত" maxLength={30} />
        <Field label="পিন (৬ ডিজিট)" value={pin} onChangeText={(v) => setPin(digits(v))} keyboardType="number-pad"
          autoComplete="new-password" placeholder="••••••" maxLength={6} secureToggle />
        <Field label="পিন আবার লিখুন" value={confirmPin} onChangeText={(v) => setConfirmPin(digits(v))} keyboardType="number-pad"
          autoComplete="new-password" placeholder="••••••" maxLength={6} secureTextEntry error={mismatch ? 'পিন মেলে না' : null} />
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: consent }} onPress={() => setConsent((c) => !c)}
          style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
          <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.brand, marginTop: 2,
            backgroundColor: consent ? colors.brand : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
            {consent && <Text style={{ color: colors.white, fontWeight: '800' }}>✓</Text>}
          </View>
          <Text style={{ flex: 1, color: colors.text, fontSize: 14, lineHeight: 20 }}>
            আমার বয়স ১৮ বছর বা তার বেশি। আমি অপূর্ণতা সম্পর্কে ও নিরাপত্তা নির্দেশনা পড়েছি এবং মেনে চলব।
          </Text>
        </Pressable>
        {error && <Banner text={error} />}
        <Button label="রেজিস্টার করুন" onPress={() => void submit()} busy={busy} />
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 8 }}>
          <P soft>একাউন্ট আছে?</P>
          <LinkText label="লগইন করুন" onPress={() => nav.back()} />
        </View>
      </Card>
    </Screen>
  );
}
