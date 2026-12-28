import { ListenerMoneyCard } from './ListenerMoney';
import { DeviceSettings } from './DeviceSettings';
import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { pickPhoto } from '../photo-picker';
import { useSignedIn } from '../auth';
import { useNav } from '../nav';
import { useBiometricSetting } from '../security';
import { changeAccountPin } from '../supabase';
import { colors } from '../theme';
import { Banner, Button, Card, Chip, Field, H2, LinkText, P, Screen } from '../ui';
import { CategoryEditor } from '../v3-screens';

const digits = (v: string) => v.replace(/\D/g, '');

export function ProfileScreen() {
  const { supabase, config, profile, session, refreshProfile, signOut } = useSignedIn();
  const nav = useNav();
  const [nickname, setNickname] = useState(profile.nickname);
  const [language, setLanguage] = useState(profile.language || 'bn');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pins, setPins] = useState({ current: '', next: '', confirm: '' });
  const [pinBusy, setPinBusy] = useState(false);
  const [pinFeedback, setPinFeedback] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const biometric = useBiometricSetting();
  const [photoBusy, setPhotoBusy] = useState(false);

  async function changePhoto(camera: boolean) {
    if (photoBusy) return;
    setPhotoBusy(true); setMsg(null);
    try {
      const photo = await pickPhoto(camera, true);
      if (!photo) return;
      if (!photo.base64) throw new Error('missing image');
      const bytes = Uint8Array.from(atob(photo.base64), c => c.charCodeAt(0));
      const mime = photo.mimeType ?? 'image/jpeg';
      if (bytes.length > 5 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(mime)) {
        setMsg({ ok: false, text: '৫ মেগাবাইটের কম আকারের জেপিজি, পিএনজি বা ওয়েবপি ছবি দিন।' }); return;
      }
      const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
      const path = `${profile.id}/profile-${Date.now()}.${ext}`;
      const bucket = supabase.storage.from('avatars');
      const { error } = await bucket.upload(path, bytes.buffer as ArrayBuffer, { contentType: mime, upsert: false });
      if (error) throw error;
      const url = bucket.getPublicUrl(path).data.publicUrl;
      const saved = await supabase.from('profiles').update({ avatar_url: url }).eq('id', profile.id);
      if (saved.error) { await bucket.remove([path]); throw saved.error; }
      const old = profile.avatar_url?.split('/storage/v1/object/public/avatars/')[1];
      if (old?.startsWith(`${profile.id}/`)) await bucket.remove([decodeURIComponent(old)]);
      await refreshProfile(); setMsg({ ok: true, text: 'প্রোফাইল ছবি সংরক্ষিত হয়েছে।' });
    } catch { setMsg({ ok: false, text: 'ছবি সংরক্ষণ করা যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।' }); }
    finally { setPhotoBusy(false); }
  }

  async function save() {
    setMsg(null);
    if (nickname.trim().length < 2) { setMsg({ ok: false, text: 'ডাকনাম কমপক্ষে ২ অক্ষরের হতে হবে' }); return; }
    setSaving(true);
    const { error } = await supabase.from('profiles').update({ nickname: nickname.trim(), language }).eq('id', profile.id);
    setSaving(false);
    if (error) { setMsg({ ok: false, text: 'সংরক্ষণ করা যায়নি' }); return; }
    await refreshProfile();
    setMsg({ ok: true, text: 'সংরক্ষিত হয়েছে' });
  }

  async function changePin() {
    const email = session?.user.email;
    if (!email) return;
    if (pins.next !== pins.confirm) { setPinFeedback('নতুন পিন দুটি মেলেনি।'); return; }
    setPinBusy(true);
    setPinFeedback('');
    try {
      const error = await changeAccountPin(config, email, pins.current, pins.next);
      if (!error) setPins({ current: '', next: '', confirm: '' });
      setPinFeedback(error ?? 'পিন পরিবর্তন হয়েছে। পরের লগইনে নতুন পিন ব্যবহার করুন।');
    } catch {
      setPinFeedback('পিন পরিবর্তন করা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setPinBusy(false);
    }
  }

  return (
    <Screen title="প্রোফাইল" subtitle="আপনার তথ্য ও সেটিংস">
      {profile.role === 'b' ? <ListenerMoneyCard /> : <Card dark style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={{ width: 60, height: 60, borderRadius: 18, backgroundColor: '#14B8A6', alignItems: 'center', justifyContent: 'center' }}>
          {profile.avatar_url ? <Image source={{ uri: profile.avatar_url }} style={{ width: 60, height: 60, borderRadius: 18 }} />
            : <Text style={{ color: colors.white, fontSize: 26, fontWeight: '800' }}>{profile.nickname.charAt(0).toUpperCase() || '?'}</Text>}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.white, fontSize: 18, fontWeight: '700' }}>{profile.nickname}</Text>
          <P light small>{(profile.role === 'b' ? 'দল বি — Listener' : 'দল এ — Caller') + (profile.is_verified ? ' · ভেরিফায়েড' : '')}</P>
        </View>
      </Card>}

      <Card>
        <H2>ব্যক্তিগত তথ্য</H2>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button label="গ্যালারি থেকে ছবি" variant="outline" busy={photoBusy} onPress={() => void changePhoto(false)} />
          <Button label="ক্যামেরা দিয়ে ছবি" variant="outline" busy={photoBusy} onPress={() => void changePhoto(true)} />
        </View>
        <Field label="ডাকনাম" value={nickname} onChangeText={setNickname} maxLength={30} />
        <P bold>ভাষা</P>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip label="বাংলা" active={language === 'bn'} onPress={() => setLanguage('bn')} />
          <Chip label="ইংরেজি" active={language === 'en'} onPress={() => setLanguage('en')} />
        </View>
        {msg && <Banner tone={msg.ok ? 'success' : 'error'} text={msg.text} />}
        <Button label="সংরক্ষণ করুন" onPress={() => void save()} busy={saving} />
      </Card>

      <DeviceSettings />

      <Card>
        <H2>নিরাপত্তা · লগইন পিন পরিবর্তন</H2>
        <Field label="বর্তমান পিন" value={pins.current} onChangeText={(v) => setPins((p) => ({ ...p, current: digits(v) }))} keyboardType="number-pad" maxLength={6} secureTextEntry />
        <Field label="নতুন পিন" value={pins.next} onChangeText={(v) => setPins((p) => ({ ...p, next: digits(v) }))} keyboardType="number-pad" maxLength={6} secureTextEntry />
        <Field label="নতুন পিন আবার লিখুন" value={pins.confirm} onChangeText={(v) => setPins((p) => ({ ...p, confirm: digits(v) }))} keyboardType="number-pad" maxLength={6} secureTextEntry />
        <Button label={pinBusy ? 'পরিবর্তন হচ্ছে…' : 'পিন পরিবর্তন করুন'} onPress={() => void changePin()} busy={pinBusy} disabled={!session?.user.email} />
        {pinFeedback ? <P small>{pinFeedback}</P> : null}
      </Card>

      <Card>
        <H2>অ্যাপ লক</H2>
        <P soft small>অ্যাপ খুলতে আঙুলের ছাপ, ফেস বা ফোনের স্ক্রিন লক লাগবে। এটি শুধু এই ফোনে থাকে।</P>
        {biometric.available ? (
          <Button variant={biometric.enabled ? 'outline' : 'primary'} label={biometric.enabled ? 'অ্যাপ লক বন্ধ করুন' : 'অ্যাপ লক চালু করুন'}
            onPress={() => void biometric.set(!biometric.enabled)} />
        ) : <P soft small>এই ফোনে আঙুলের ছাপ বা স্ক্রিন লক সেট করা নেই।</P>}
        <LinkText label="লগইন অপশন: আঙুলের ছাপ / পাসকি" onPress={() => nav.push({ name: 'login-options' })} />
      </Card>

      {profile.role === 'b' ? <CategoryEditor /> : null}

      {profile.role === 'b' ? (
        <Card>
          <H2>শ্রোতা প্রোফাইল ও পেমেন্ট</H2>
          <P soft small>পরীক্ষামূলক: নমুনা তথ্য দিয়ে চলে</P>
          <Button variant="outline" label="আমার পরিচিতি (ছবি, পরিচিতি, শখ)" onPress={() => nav.push({ name: 'listener-profile' })} />
          <Button variant="outline" label="পরিচয় যাচাই (KYC)" onPress={() => nav.push({ name: 'kyc' })} />
          <Button variant="outline" label="আয় উত্তোলন (বিকাশ, নগদ, ব্যাংক)" onPress={() => nav.push({ name: 'payout' })} />
        </Card>
      ) : null}

      <Card>
        <P bold>ফোন নম্বর</P>
        <P soft small>গোপন রাখা হয়েছে — অন্য কেউ দেখতে পাবে না</P>
        <P bold>নিরাপদ যোগাযোগ</P>
        <P soft small>আপনার সেশন এনক্রিপ্টেড চ্যানেলে হয়</P>
      </Card>

      <Button variant="outline" label="বের হয়ে যান" busy={loggingOut}
        onPress={() => { setLoggingOut(true); void signOut().finally(() => setLoggingOut(false)); }} />
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 20 }}>
        <LinkText label="আমাদের সম্পর্কে" onPress={() => nav.push({ name: 'about' })} />
        <LinkText label="নিরাপত্তা নির্দেশনা" onPress={() => nav.push({ name: 'safety' })} />
      </View>
      <P soft small>Opurnota © 2026</P>
    </Screen>
  );
}

