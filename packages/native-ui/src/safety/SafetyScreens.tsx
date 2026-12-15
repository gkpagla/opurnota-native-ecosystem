import { useSignedIn } from '../auth';
import { useNav } from '../nav';
import { P, Screen } from '../ui';
import { BlockedList, PendingRatings, ReportBlockCard } from './SafetyPanels';

/** Ratings still to give (Guest) and the block list. Sandbox builds only, like the safety backend. */
export function SafetyCenterScreen() {
  const nav = useNav();
  const { profile } = useSignedIn();
  return (
    <Screen title="রেটিং ও ব্লক তালিকা" onBack={() => nav.back()}>
      {profile.role === 'a' ? <P soft small>শেষ হওয়া সেশনে ৭ দিনের মধ্যে রেটিং দিতে পারবেন। রেটিং শুধু গড় হিসেবে দেখানো হয়।</P> : null}
      <PendingRatings />
      <BlockedList />
    </Screen>
  );
}

/** Report and/or block a Listener (from the Guest's listener sheet). */
export function ReportUserScreen({ userId, nickname }: { userId: string; nickname: string }) {
  const nav = useNav();
  return (
    <Screen title="রিপোর্ট বা ব্লক" subtitle={nickname} onBack={() => nav.back()}>
      <P soft small>ব্লক করলে আপনারা একে অপরকে তালিকায় দেখবেন না এবং সেশন বা বুকিং হবে না। রিপোর্ট অ্যাডমিন দেখবেন।</P>
      <ReportBlockCard user={{ id: userId, nickname, role: 'b' }} onBlocked={() => nav.back()} />
    </Screen>
  );
}
