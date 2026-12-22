import { useKeyboardLift } from './keyboard';
import { useState } from 'react';
import { Image, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAdmin } from './session';
import { colors } from './theme';
import { Btn, Note } from './ui';

const input = { borderWidth: 1.5, borderColor: colors.border, borderRadius: 26, paddingHorizontal: 18, minHeight: 52, backgroundColor: colors.white, color: colors.text } as const;

export function Login() {
  const { status, signIn, verifyCode, signOut } = useAdmin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const insets = useSafeAreaInsets();

  async function run(job: () => Promise<string | null>) {
    setBusy(true); setError('');
    setError((await job()) ?? '');
    setBusy(false);
  }

  const kb = useKeyboardLift();
  return (
    <View ref={kb.ref} collapsable={false} style={{ flex: 1, backgroundColor: colors.bg }}>
    <View style={{ flex: 1, paddingBottom: kb.lift }}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, paddingTop: insets.top + 24, paddingBottom: (kb.lift > 0 ? 0 : insets.bottom) + 24, gap: 12 }}>
      <View style={{ alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <Image source={require('../assets/icon.png') as number} style={{ width: 84, height: 84, borderRadius: 22 }} />
        <Text style={{ fontSize: 24, fontWeight: '800', color: colors.brandDark }}>অপূর্নতা অ্যাডমিন</Text>
        <Text style={{ color: colors.muted }}>শুধু অনুমোদিত অ্যাডমিনদের জন্য</Text>
      </View>
      {error ? <Note tone="error" text={error} /> : null}
      {status === 'needs_code' ? (
        <>
          <Text style={{ color: colors.muted }}>অথেনটিকেটর অ্যাপের ৬ ডিজিটের কোড দিন।</Text>
          <TextInput accessibilityLabel="কোড" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} style={input} placeholder="000000" />
          <Btn label="যাচাই করুন" busy={busy} disabled={code.trim().length !== 6} onPress={() => void run(() => verifyCode(code))} />
          <Btn label="অন্য অ্যাকাউন্টে যান" kind="outline" onPress={() => void signOut()} />
        </>
      ) : status === 'no_access' ? (
        <>
          <Note tone="error" text="এই অ্যাকাউন্টের চ্যাট বা টাকার অ্যাক্সেস নেই। মালিকের কাছে অ্যাক্সেস চান।" />
          <Btn label="সাইন আউট" kind="outline" onPress={() => void signOut()} />
        </>
      ) : (
        <>
          <TextInput accessibilityLabel="ইমেইল" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" style={input} placeholder="ইমেইল" />
          <TextInput accessibilityLabel="পাসওয়ার্ড" value={password} onChangeText={setPassword} secureTextEntry style={input} placeholder="পাসওয়ার্ড" />
          <Btn label="সাইন ইন" busy={busy} disabled={!email.trim() || !password} onPress={() => void run(() => signIn(email, password))} />
        </>
      )}
    </ScrollView>
    </View>
    </View>
  );
}
