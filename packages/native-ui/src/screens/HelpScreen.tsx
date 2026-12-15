import { useState } from 'react';
import { useApp } from '../auth';
import { helpFaq } from './help-faq';
import { useNav } from '../nav';
import { Button, Card, Field, H2, P, Screen } from '../ui';

export function HelpScreen() {
  const nav = useNav();
  const { role } = useApp();
  const [open, setOpen] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState(false);
  return <Screen title="সহায়তা" subtitle="সাধারণ প্রশ্ন ও সমস্যা" onBack={() => nav.back()}>
    <Card><H2>সাধারণ প্রশ্ন</H2>
      {helpFaq(role).map((item, i) => <Card key={item.question}>
        <Button variant="outline" label={item.question} onPress={() => setOpen(open === i ? null : i)} />
        {open === i && <P>{item.answer}</P>}
      </Card>)}
    </Card>
    <Button variant="outline" label="সহায়তা চ্যাট খুলুন" onPress={() => nav.setTab('support')} />
    <Card><H2>সমস্যা জানান</H2>
      <P soft small>নমুনা ফর্ম। এখান থেকে এখন কোনো বার্তা পাঠানো হবে না।</P>
      <Field label="সমস্যার বিবরণ" value={message} onChangeText={v => { setMessage(v); setPreview(false); }} multiline maxLength={1000} />
      <Button label="প্রিভিউ দেখুন" disabled={!message.trim()} onPress={() => setPreview(true)} />
      {preview && <Card><H2>আপনার খসড়া</H2><P>{message.trim()}</P><P soft small>বার্তা পাঠানো হয়নি।</P></Card>}
    </Card>
  </Screen>;
}

