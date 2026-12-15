import { useState } from 'react';
import { useNav } from '../nav';
import { Button, Card, Field, H2, P, Screen } from '../ui';

const FAQ = [
  { q: 'নোটিশ কোথায় দেখব?', a: 'মেনু থেকে নোটিশ বোর্ড খুলুন। একটি নোটিশ চাপলে বিস্তারিত দেখবেন।' },
  { q: 'প্রোফাইল কোথায় পাব?', a: 'মেনু থেকে প্রোফাইল ও সেটিংস খুলুন।' },
  { q: 'সমস্যা হলে কী করব?', a: 'নিচের ফর্মে সমস্যাটি লিখে নমুনা প্রিভিউ দেখতে পারেন। লাইভ সহায়তার অপশন থাকলে সেটিও ব্যবহার করতে পারেন।' },
];

export function HelpScreen() {
  const nav = useNav();
  const [open, setOpen] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState(false);
  return <Screen title="সহায়তা" subtitle="সাধারণ প্রশ্ন ও সমস্যা" onBack={() => nav.back()}>
    <Card><H2>সাধারণ প্রশ্ন</H2>
      {FAQ.map((item, i) => <Card key={item.q}>
        <Button variant="outline" label={item.q} onPress={() => setOpen(open === i ? null : i)} />
        {open === i && <P>{item.a}</P>}
      </Card>)}
    </Card>
    <Card><H2>সমস্যা জানান</H2>
      <P soft small>নমুনা ফর্ম। এখান থেকে এখন কোনো বার্তা পাঠানো হবে না।</P>
      <Field label="সমস্যার বিবরণ" value={message} onChangeText={v => { setMessage(v); setPreview(false); }} multiline maxLength={1000} />
      <Button label="প্রিভিউ দেখুন" disabled={!message.trim()} onPress={() => setPreview(true)} />
      {preview && <Card><H2>আপনার খসড়া</H2><P>{message.trim()}</P><P soft small>বার্তা পাঠানো হয়নি।</P></Card>}
    </Card>
  </Screen>;
}
