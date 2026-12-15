import { LegalReading } from './LegalReading';
import { useNav } from '../nav';
import { Card, H2, LinkText, P, Screen } from '../ui';

/** Same text as the live /about page. */
export function AboutScreen() {
  const nav = useNav();
  return (
    <Screen title="অপূর্ণতা সম্পর্কে" onBack={() => nav.back()}>
      <Card>
        <P>অপূর্ণতা বন্ধুত্বপূর্ণ অডিও ও ভিডিও কথোপকথনের একটি অনলাইন প্ল্যাটফর্ম। এখানে অতিথি মনোযোগী শ্রোতার সঙ্গে নিজের গল্প ও অনুভূতি ভাগ করতে পারেন।</P>
        <P>এই সেবা চিকিৎসা, রোগ নির্ণয় বা পেশাদার থেরাপি প্রদান করে না।</P>
        <H2>সম্মানজনক ব্যবহার</H2>
        <P>যৌনসেবা, অশ্লীল আচরণ, হয়রানি, প্রতারণা ও ব্ল্যাকমেইল নিষিদ্ধ। যেকোনো সময় সেশন শেষ করতে পারবেন। সমস্যায় অ্যাপের সাপোর্টে জানান।</P>
        <P>সেশনের আগে বর্তমান ফি দেখুন। কোনো মানসিক ফলাফল বা আয়ের নিশ্চয়তা দেওয়া হয় না।</P>
        <LinkText label="নিরাপত্তা নির্দেশনা" onPress={() => nav.push({ name: 'safety' })} />
        <LinkText label="শর্তাবলি" onPress={() => nav.push({ name: 'policy', doc: 'terms' })} />
        <LinkText label="গোপনীয়তা নীতি" onPress={() => nav.push({ name: 'policy', doc: 'privacy' })} />
        <LinkText label="টাকা ফেরত নীতি" onPress={() => nav.push({ name: 'policy', doc: 'refund' })} />
      </Card>
    </Screen>
  );
}

/** Same text as the live /safety page. */
export function SafetyScreen() {
  const nav = useNav();
  return (
    <Screen title="নিরাপত্তা নির্দেশনা" onBack={() => nav.back()}>
      <LegalReading title="নিরাপত্তা নীতি" version={null} date={null}>
        <P soft>আইনজীবী-পর্যালোচিত নিরাপত্তা নীতি প্রকাশিত হলে এখানে দেখা যাবে।</P>
      </LegalReading>
      <Card>
        <H2>ব্যবহারের নিরাপত্তা নির্দেশনা</H2>
        <P>নিজের পিন, পাসওয়ার্ড, OTP, ব্যাংক তথ্য বা পরিচয়পত্র অন্য ব্যবহারকারীকে দেবেন না।</P>
        <P>সেশন চালিয়ে যেতে কোনো চাপ গ্রহণ করবেন না। অস্বস্তি হলে সেশন শেষ করে সাপোর্টে রিপোর্ট করুন।</P>
        <P>অশ্লীলতা, যৌনসেবার প্রস্তাব, হুমকি, হয়রানি ও ব্যক্তিগত তথ্যের অপব্যবহার নিষিদ্ধ। অনুমতি ছাড়া অন্যের কথোপকথন রেকর্ড বা প্রকাশ করবেন না।</P>
        <P>জরুরি স্বাস্থ্য বা নিরাপত্তা সমস্যায় স্থানীয় জরুরি সহায়তা নিন। অপূর্ণতা জরুরি সেবা প্রদান করে না।</P>
        <LinkText label="অপূর্ণতা সম্পর্কে" onPress={() => nav.push({ name: 'about' })} />
      </Card>
    </Screen>
  );
}

