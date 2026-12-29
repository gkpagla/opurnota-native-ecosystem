import { useEffect, useState } from 'react';
import { Alert, Image, Linking, Platform, Pressable, Text, View } from 'react-native';
import { PIN_REGEX, checkBirthDate, identityToDisplay, identityToProfilePhone } from '@opurnota/shared-core';
import {
  GUARD_ERROR_BN, deviceHash, precheckRegistration, recordDevice, requestRegistrationOtp, useAuthConfig, verifyRegistrationOtp,
} from '../account-guard';
import { useReferralLink } from '../referral-links';
import { cleanCode, referDefinitive, referError, saveReferResult } from '../refer';
import { useApp } from '../auth';
import { useNav } from '../nav';
import { passkeySupported, signInWithNativePasskey } from '../passkey';
import { PhoneField, phoneErrorText, usePhoneValue } from '../phone-input';
import { biometricReady, enableQuickLogin, quickLoginInfo, signInWithQuickLogin, type QuickLoginInfo } from '../quick-login';
import { credentialsFor } from '../supabase';
import { colors } from '../theme';
import { Banner, BrandLogo, Button, Card, Field, LinkText, P, Screen } from '../ui';

const digits = (value: string) => value.replace(/\D/g, '');
const roleName = (role: 'a' | 'b') => (role === 'a' ? 'অতিথি' : 'শ্রোতা');

function Brand({ subtitle, logo }: { subtitle: string; logo?: number }) {
  return (
    <View style={{ alignItems: 'center', marginTop: 24, marginBottom: 8 }}>
      <View style={{ marginBottom: 12 }}><BrandLogo size={96} round={24} /></View>
      <Text style={{ fontSize: 26, fontWeight: '800', color: colors.text }}>অপূর্ণতা</Text>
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
      <LinkText label="শর্তাবলি ও নীতিমালা" onPress={() => nav.push({ name: 'policy', doc: 'terms' })} />
    </View>
  );
}

function Checkbox({ checked, onToggle, children }: { checked: boolean; onToggle: () => void; children: string }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityLabel={children} accessibilityState={{ checked }} onPress={onToggle}
      style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
      <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.brand, marginTop: 2,
        backgroundColor: checked ? colors.brand : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
        {checked && <Text style={{ color: colors.white, fontWeight: '800' }}>✓</Text>}
      </View>
      <Text style={{ flex: 1, color: colors.text, fontSize: 14, lineHeight: 20 }}>{children}</Text>
    </Pressable>
  );
}

const guardText = (code: string) => GUARD_ERROR_BN[code] ?? 'কিছু একটা সমস্যা হয়েছে। আবার চেষ্টা করুন।';

/**
 * Phone + 6-digit PIN login (live identity mapping for Bangladesh numbers), plus, when Admin has
 * them ON: international numbers, fingerprint/face quick login and passkey.
 */
export function LoginScreen({ logo }: { logo?: number }) {
  const { supabase, role } = useApp();
  const nav = useNav();
  const auth = useAuthConfig(supabase, role);
  const phone = usePhoneValue();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'pin' | 'quick' | 'passkey' | null>(null);
  const [quick, setQuick] = useState<QuickLoginInfo | null>(null);
  const [canBiometric, setCanBiometric] = useState(false);
  const [rememberBiometric, setRememberBiometric] = useState(true);

  useEffect(() => {
    void quickLoginInfo().then((info) => setQuick(info && info.role === role ? info : null));
    void biometricReady().then(setCanBiometric);
  }, [role]);
  const biometricOn = auth.biometric_enabled && canBiometric;
  const passkeyOn = auth.passkey_enabled && passkeySupported();

  async function submit() {
    setError(null);
    const parsed = phone.parsed;
    const phoneError = phoneErrorText(parsed, auth.international_enabled);
    if (phoneError || !parsed.ok) return setError(phoneError ?? 'সঠিক ফোন নম্বর দিন');
    if (!PIN_REGEX.test(pin)) return setError('পিন অবশ্যই ৬ ডিজিটের হতে হবে');
    setBusy('pin');
    try {
      const credentials = await credentialsFor(parsed.identity, pin);
      const { error: authError } = await supabase.auth.signInWithPassword(credentials);
      if (authError) {
        setError(/invalid login credentials/i.test(authError.message) ? 'ফোন নম্বর বা পিন সঠিক নয়' : authError.message || 'লগইন ব্যর্থ হয়েছে।');
        return;
      }
      const { data: me } = await supabase.auth.getUser();
      const { data: closed } = me.user ? await supabase.from('support_threads').select('blocked').eq('user_id', me.user.id).maybeSingle() : { data: null };
      if (closed?.blocked) {
        await supabase.auth.signOut();
        setError('আপনার বিরুদ্ধে অভিযোগের কারণে আপনার অ্যাকাউন্ট বন্ধ করা হয়েছে। ভুল মনে হলে সাপোর্টে যোগাযোগ করুন।');
        return;
      }
      if (biometricOn && !quick && rememberBiometric) {
        // Optional; if the user cancels the fingerprint prompt they are still signed in.
        await enableQuickLogin(credentials, { display: identityToDisplay(parsed.identity), role }).catch(() => undefined);
      }
      void recordDevice(supabase);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'লগইন ব্যর্থ হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setBusy(null);
    }
  }

  async function quickLogin() {
    setError(null);
    setBusy('quick');
    try {
      const result = await signInWithQuickLogin(supabase);
      if (result.ok) { void recordDevice(supabase); return; }
      if (result.reason === 'stale') {
        setQuick(null);
        setError('পিন বদলানো হয়েছে বা ফোনের লক বদলেছে। একবার ফোন নম্বর ও পিন দিয়ে লগইন করুন।');
      } else if (result.reason === 'failed') {
        setError(result.message || 'লগইন ব্যর্থ হয়েছে। আবার চেষ্টা করুন।');
      }
    } finally {
      setBusy(null);
    }
  }

  async function passkeyLogin() {
    setError(null);
    setBusy('passkey');
    try {
      const result = await signInWithNativePasskey(supabase);
      if (result.ok) void recordDevice(supabase);
      else if (!result.cancelled) setError('পাসকি দিয়ে লগইন হয়নি। আবার চেষ্টা করুন অথবা পিন ব্যবহার করুন।');
    } finally {
      setBusy(null);
    }
  }

  return (
    <Screen>
      <Brand subtitle={role === 'a' ? "আপনার অ্যাকাউন্টে লগইন করুন" : "শ্রোতা অ্যাকাউন্টে লগইন করুন"} logo={logo} />
      <InfoLinks />
      <Card>
        <Text style={{ fontSize: 16, fontWeight: '700' }}>লগইন</Text>
        {biometricOn && quick && (
          <Button label={`আঙুলের ছাপ / ফেস দিয়ে লগইন (${quick.display})`} onPress={() => void quickLogin()}
            busy={busy === 'quick'} disabled={busy !== null} />
        )}
        {passkeyOn && (
          <Button label="পাসকি দিয়ে লগইন করুন" variant="outline" onPress={() => void passkeyLogin()}
            busy={busy === 'passkey'} disabled={busy !== null} />
        )}
        <PhoneField value={phone.value} onChange={phone.setValue} international={auth.international_enabled} />
        <Field label="পিন (৬ ডিজিট)" value={pin} onChangeText={(v) => setPin(digits(v))} keyboardType="number-pad"
          autoComplete="current-password" placeholder="••••••" maxLength={6} secureToggle />
        {biometricOn && !quick && (
          <Checkbox checked={rememberBiometric} onToggle={() => setRememberBiometric((v) => !v)}>
            পরেরবার এই ফোনে আঙুলের ছাপ / ফেস দিয়ে লগইন করব
          </Checkbox>
        )}
        {error && <Banner text={error} />}
        <Button label="লগইন করুন" onPress={() => void submit()} busy={busy === 'pin'} disabled={busy !== null} />
        <View style={{ alignItems: 'center', marginTop: 10, gap: 4 }}>
          <LinkText label={`${roleName(role)} হিসেবে রেজিস্ট্রেশন করুন`} onPress={() => nav.push({ name: 'register' })} />
        </View>
        {Platform.OS === 'web' && (
          <View style={{ alignItems: 'center', gap: 6 }}>
            <LinkText label="অ্যান্ড্রয়েড অ্যাপ ডাউনলোড করুন" onPress={() => void Linking.openURL('https://opurnota-ota.opurnota-bd.workers.dev/dl/guest/production/opurnota-guest-1.0.4.apk')} />
            <LinkText label="টেলিগ্রামে যোগ দিন" onPress={() => void Linking.openURL('https://t.me/+JV7ux3YA7oY1NThl')} />
          </View>
        )}
      </Card>
    </Screen>
  );
}

/**
 * Registration for this app's role only (Guest app registers guests, Listener app registers listeners).
 * Bangladesh or international number, birth date (18+), and an SMS code when Admin has OTP ON.
 */
export function RegisterScreen() {
  const referralLink = useReferralLink();
  const [referralCode, setReferralCode] = useState(referralLink.code);
  useEffect(() => { if (referralLink.code) setReferralCode(referralLink.code); }, [referralLink.code]);
  const { supabase, role } = useApp();
  const [referrerName, setReferrerName] = useState('');
  const [badLink, setBadLink] = useState(false);
  // A code that came from an invite link is locked: nobody can edit it. A wrong code in a link never blocks registration.
  const fromLink = referralLink.code !== '' && referralCode === referralLink.code;
  useEffect(() => {
    let alive = true;
    setReferrerName('');
    if (referralCode.length !== 6) return undefined;
    void supabase.rpc('refer_preview', { p_code: referralCode }).then(({ data, error: previewError }) => {
      if (!alive) return;
      const d = data as { valid?: boolean; name?: string } | null;
      if (d?.valid && d.name) setReferrerName(d.name);
      else if (!previewError && d?.valid === false && fromLink) { setBadLink(true); setReferralCode(''); void referralLink.clear(); }
    }, () => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, referralCode]);
  const nav = useNav();
  const auth = useAuthConfig(supabase, role);
  const phone = usePhoneValue();
  const [nickname, setNickname] = useState('');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [dob, setDob] = useState({ day: '', month: '', year: '' });
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [otp, setOtp] = useState<{ challengeId: string; identity: string; sentAt: number } | null>(null);
  const [code, setCode] = useState('');
  const mismatch = confirmPin.length > 0 && pin !== confirmPin;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!otp) return undefined;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [otp]);

  /** Validates the form; returns what signUp needs or sets an error. */
  async function validate() {
    const parsed = phone.parsed;
    const phoneError = phoneErrorText(parsed, auth.international_enabled);
    if (phoneError || !parsed.ok) { setError(phoneError ?? 'সঠিক ফোন নম্বর দিন'); return null; }
    if (nickname.trim().length < 2) { setError('ডাকনাম কমপক্ষে ২ অক্ষরের হতে হবে'); return null; }
    const birth = checkBirthDate(`${dob.year}-${dob.month}-${dob.day}`);
    if (!birth.ok) {
      setError(birth.error === 'under_18' ? GUARD_ERROR_BN.under_18 ?? '' : 'সঠিক জন্ম তারিখ দিন (দিন / মাস / বছর)');
      return null;
    }
    if (!PIN_REGEX.test(pin)) { setError('পিন অবশ্যই ৬ ডিজিটের হতে হবে'); return null; }
    if (pin !== confirmPin) { setError('দুটি পিন একই নয়'); return null; }
    if (!consent) { setError('রেজিস্ট্রেশনের জন্য বয়স ১৮+ এবং নিরাপত্তা নির্দেশনা মেনে চলার সম্মতি দিন।'); return null; }
    return { identity: parsed.identity, birthDate: birth.iso };
  }

  async function signUp(identity: string, birthDate: string, ticket: string | null) {
    const { email, password } = await credentialsFor(identity, pin);
    const device = auth.server ? await deviceHash() : null;
    const metadata: Record<string, unknown> = { phone: identityToProfilePhone(identity), role, nickname: nickname.trim() };
    if (auth.server) {
      // Read and removed by the server's account guard; the live server never receives these.
      Object.assign(metadata, { birth_date: birthDate, age_confirmed: true, client: 'native', platform: 'android', device_hash: device });
      if (ticket) metadata.otp_ticket = ticket;
    }
    const { data, error: authError } = await supabase.auth.signUp({ email, password, options: { data: metadata } });
    if (authError) {
      const msg = authError.message.toLowerCase();
      setError(msg.includes('already') ? GUARD_ERROR_BN.already_registered ?? ''
        : msg.includes('database error') ? 'রেজিস্ট্রেশন সার্ভারে আটকে গেছে। তথ্যগুলো দেখে আবার চেষ্টা করুন বা সাপোর্টে জানান।'
        : authError.message || 'রেজিস্ট্রেশন ব্যর্থ হয়েছে।');
    } else if (!data.session) {
      setError('অ্যাকাউন্ট তৈরি হয়নি। কিছুক্ষণ পর আবার চেষ্টা করুন বা সাপোর্টে জানান।');
    } else {
      void recordDevice(supabase);
      if (referralCode.trim()) {
        const result = await supabase.rpc('refer_claim', { p_code: cleanCode(referralCode), p_via: 'link' });
        const claimed = result.data as { name?: string } | null;
        await saveReferResult(result.error ? { ok: false, error: referError(result.error) } : { ok: true, name: claimed?.name ?? '' });
        if (!result.error) await referralLink.clear();
        else if (referDefinitive(result.error)) { await referralLink.clear(); Alert.alert('নিবন্ধন সফল', `রেফার যুক্ত হয়নি। ${referError(result.error)}`); }
        // Network problem: the code stays saved and is tried again when the app opens.
      }
    }
  }

  async function sendCode(identity: string) {
    const result = await requestRegistrationOtp(supabase, { identity, role, device: await deviceHash() });
    if (!result.ok) { setError(guardText(result.error)); return; }
    setOtp({ challengeId: result.challengeId, identity, sentAt: Date.now() });
    setCode(result.sandboxCode ?? '');
    setInfo(`${identityToDisplay(identity)} নম্বরে ৬ ডিজিটের কোড পাঠানো হয়েছে।${result.sandboxCode ? ' (স্যান্ডবক্স: কোড বসানো হয়েছে)' : ''}`);
  }

  async function submit() {
    setError(null);
    setInfo(null);
    const form = await validate();
    if (!form) return;
    setBusy(true);
    try {
      let otpRequired = false;
      if (auth.server) {
        const pre = await precheckRegistration(supabase, { identity: form.identity, role, birthDate: form.birthDate, device: await deviceHash() });
        if (!pre.ok) return setError(guardText(pre.error));
        otpRequired = pre.otpRequired;
      }
      if (otpRequired) return await sendCode(form.identity);
      await signUp(form.identity, form.birthDate, null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'রেজিস্ট্রেশন ব্যর্থ হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setBusy(false);
    }
  }

  async function submitCode() {
    if (!otp) return;
    setError(null);
    const form = await validate();
    if (!form) return;
    if (form.identity !== otp.identity) { setOtp(null); return setError('ফোন নম্বর বদলেছে, আবার কোড নিন।'); }
    if (!/^\d{6}$/.test(code)) return setError('৬ ডিজিটের কোড দিন');
    setBusy(true);
    try {
      const result = await verifyRegistrationOtp(supabase, otp.challengeId, code);
      if (!result.ok) {
        if (result.error === 'expired' || result.error === 'too_many_attempts' || result.error === 'invalid_challenge') setOtp(null);
        return setError(guardText(result.error) + (result.attemptsLeft !== undefined ? ` (আর ${result.attemptsLeft} বার চেষ্টা করা যাবে)` : ''));
      }
      await signUp(form.identity, form.birthDate, result.ticket);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'রেজিস্ট্রেশন ব্যর্থ হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setBusy(false);
    }
  }

  if (otp) {
    const waitLeft = Math.max(0, auth.otp_cooldown_seconds - Math.floor((Date.now() - otp.sentAt) / 1000));
    return (
      <Screen title="ফোন নম্বর যাচাই" subtitle="SMS-এ পাওয়া কোড দিন" onBack={() => { setOtp(null); setInfo(null); }}>
        <Card>
          {info && <Banner text={info} tone="info" />}
          <Field label="যাচাই কোড (৬ ডিজিট)" value={code} onChangeText={(v) => setCode(digits(v).slice(0, 6))} keyboardType="number-pad"
            autoComplete="sms-otp" textContentType="oneTimeCode" placeholder="••••••" maxLength={6} />
          {error && <Banner text={error} />}
          <Button label="যাচাই করে নিবন্ধন করুন" onPress={() => void submitCode()} busy={busy} />
          <Button label={waitLeft > 0 ? `আবার কোড পাঠান (${waitLeft} সেকেন্ড পর)` : 'আবার কোড পাঠান'} variant="outline"
            disabled={busy || waitLeft > 0} onPress={() => { setBusy(true); void sendCode(otp.identity).finally(() => setBusy(false)); }} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen title={`${roleName(role)} হিসেবে রেজিস্ট্রেশন`} subtitle="অপূর্ণতায় স্বাগতম" onBack={() => nav.back()}>
      <InfoLinks />
      <Card>
        <PhoneField value={phone.value} onChange={phone.setValue} international={auth.international_enabled} />
        {referrerName ? <Banner tone="success" text={`✓ ${referrerName} আপনাকে আমন্ত্রণ জানিয়েছেন। রেফার যুক্ত হয়ে যাবে।`} /> : null}
        {badLink ? <Banner tone="info" text="লিংকের রেফার কোডটি সঠিক নয়। চাইলে রেফার ছাড়াই অ্যাকাউন্ট খুলতে পারেন।" /> : null}
        <Field label={fromLink ? 'রেফার কোড (লিংক থেকে যুক্ত, বদলানো যাবে না)' : 'রেফার কোড (থাকলে)'} value={referralCode} editable={!fromLink}
          onChangeText={(v) => { if (!fromLink) setReferralCode(cleanCode(v)); }} keyboardType="number-pad" maxLength={6} />
        <Field label="ডাকনাম" value={nickname} onChangeText={setNickname} placeholder="যেমন: রাহাত" maxLength={30} />
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>জন্ম তারিখ (১৮+ হতে হবে)</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}><Field label="দিন" value={dob.day} onChangeText={(v) => setDob((d) => ({ ...d, day: digits(v) }))} keyboardType="number-pad" placeholder="DD" maxLength={2} /></View>
            <View style={{ flex: 1 }}><Field label="মাস" value={dob.month} onChangeText={(v) => setDob((d) => ({ ...d, month: digits(v) }))} keyboardType="number-pad" placeholder="MM" maxLength={2} /></View>
            <View style={{ flex: 1.4 }}><Field label="বছর" value={dob.year} onChangeText={(v) => setDob((d) => ({ ...d, year: digits(v) }))} keyboardType="number-pad" placeholder="YYYY" maxLength={4} /></View>
          </View>
        </View>
        <Field label="পিন (৬ ডিজিট)" value={pin} onChangeText={(v) => setPin(digits(v))} keyboardType="number-pad"
          autoComplete="new-password" placeholder="••••••" maxLength={6} secureToggle />
        <Field label="পিন আবার লিখুন" value={confirmPin} onChangeText={(v) => setConfirmPin(digits(v))} keyboardType="number-pad"
          autoComplete="new-password" placeholder="••••••" maxLength={6} secureTextEntry error={mismatch ? 'পিন মেলে না' : null} />
        <Checkbox checked={consent} onToggle={() => setConsent((c) => !c)}>
          আমার বয়স ১৮ বছর বা তার বেশি। আমি অপূর্ণতা সম্পর্কে ও নিরাপত্তা নির্দেশনা পড়েছি এবং মেনে চলব। একজন মানুষ একটির বেশি অ্যাকাউন্ট খুলব না।
        </Checkbox>
        {info && <Banner text={info} tone="info" />}
        {error && <Banner text={error} />}
        <Button label={auth.otp_required ? 'কোড পাঠান' : "নিবন্ধন করুন"} onPress={() => void submit()} busy={busy} />
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 8 }}>
          <P soft>অ্যাকাউন্ট আছে?</P>
          <LinkText label="লগইন করুন" onPress={() => nav.back()} />
        </View>
      </Card>
    </Screen>
  );
}
