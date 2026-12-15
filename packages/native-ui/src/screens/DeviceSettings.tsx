import { useEffect, useState } from 'react';
import { AppState, Linking, PermissionsAndroid, Platform, Switch, View } from 'react-native';
import { saveAppearance, type AppearanceChoice } from '../appearance-preference';
import { colors, currentScheme } from '../theme';
import { Button, Card, Chip, H2, P } from '../ui';

/** Device settings only. Notification permission is controlled by Android settings. */
export function DeviceSettings() {
  const [scheme, setScheme] = useState<AppearanceChoice>(currentScheme());
  const [notifications, setNotifications] = useState<boolean | null>(null);
  const [feedback, setFeedback] = useState('');
  async function checkNotifications() {
    if (Platform.OS !== 'android' || Number(Platform.Version) < 33) return;
    try { setNotifications(await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)); }
    catch { setNotifications(null); }
  }
  useEffect(() => {
    void checkNotifications();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void checkNotifications(); });
    return () => sub.remove();
  }, []);
  async function changeScheme(value: AppearanceChoice) {
    setScheme(value);
    setFeedback('');
    try { await saveAppearance(value); } catch { setFeedback('রং বদলেছে, তবে পছন্দটি সংরক্ষণ করা যায়নি।'); }
  }
  async function openNotifications() {
    try { await Linking.openSettings(); }
    catch { setFeedback('ফোনের অ্যাপ সেটিংস খোলা যায়নি।'); }
  }
  return <Card>
    <H2>ফোনের সেটিংস</H2>
    <P bold>পর্দার রং</P>
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <Chip label="হালকা" active={scheme === 'light'} onPress={() => void changeScheme('light')} />
      <Chip label="গাঢ়" active={scheme === 'dark'} onPress={() => void changeScheme('dark')} />
    </View>
    {notifications !== null && <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <P bold>নোটিফিকেশন অনুমতি</P>
      <Switch accessibilityLabel="নোটিফিকেশন অনুমতি পরিবর্তন" value={notifications}
        trackColor={{ true: colors.brand }} onValueChange={() => void openNotifications()} />
    </View>}
    <P soft small>নোটিফিকেশনের অনুমতি ফোনের অ্যাপ সেটিংস থেকে বদলান।</P>
    <Button label="ফোনের অ্যাপ সেটিংস খুলুন" variant="outline" onPress={() => void openNotifications()} />
    {feedback ? <P soft small>{feedback}</P> : null}
  </Card>;
}

