'use client';

import { useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { Button, Card, Field, Input, PageHeader, Select, Textarea } from '@/src/ui/primitives';

export default function BroadcastPage() {
  return <RequirePermission permission="notices.manage"><Broadcast /></RequirePermission>;
}

function Broadcast() {
  const [audience, setAudience] = useState<'guest' | 'listener'>('guest');
  const [message, setMessage] = useState('');
  const [image, setImage] = useState('');
  const [scheduled, setScheduled] = useState(false);
  const [date, setDate] = useState('');
  const [hour, setHour] = useState('১২');
  const [minute, setMinute] = useState('০০');
  const [period, setPeriod] = useState('AM');

  useEffect(() => () => { if (image) URL.revokeObjectURL(image); }, [image]);

  return <>
    <PageHeader title="ব্রডকাস্ট" description="বার্তার খসড়া ও প্রিভিউ দেখুন। এটি শুধু নমুনা পর্দা।" />
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="grid content-start gap-4">
        <Field label="প্রাপক">
          <Select value={audience} onChange={e => setAudience(e.target.value as 'guest' | 'listener')}>
            <option value="guest">সব গেস্ট</option>
            <option value="listener">সব শ্রোতা</option>
          </Select>
        </Field>
        <Field label="বার্তা"><Textarea rows={5} value={message} onChange={e => setMessage(e.target.value)} placeholder="বার্তা লিখুন" /></Field>
        <Field label="ছবি (ঐচ্ছিক)">
          <Input type="file" accept="image/*" onChange={e => {
            const file = e.target.files?.[0];
            setImage(file ? URL.createObjectURL(file) : '');
          }} />
        </Field>
        {image && <Button variant="secondary" onClick={() => setImage('')}>ছবি সরান</Button>}
        <Field label="সময়সূচি">
          <Select value={scheduled ? 'later' : 'now'} onChange={e => setScheduled(e.target.value === 'later')}>
            <option value="now">এখন</option><option value="later">পরে</option>
          </Select>
        </Field>
        {scheduled && <div className="grid gap-3">
          <Field label="তারিখ"><Input type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
          <div className="grid grid-cols-3 gap-2">
            <Field label="ঘণ্টা"><Select value={hour} onChange={e => setHour(e.target.value)}>
              {Array.from({ length: 12 }, (_, i) => String(i + 1).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'.charAt(Number(d)))).map(n => <option key={n}>{n}</option>)}
            </Select></Field>
            <Field label="মিনিট"><Select value={minute} onChange={e => setMinute(e.target.value)}>
              {Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0').replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'.charAt(Number(d)))).map(n => <option key={n}>{n}</option>)}
            </Select></Field>
            <Field label="পর্ব"><Select value={period} onChange={e => setPeriod(e.target.value)}><option>AM</option><option>PM</option></Select></Field>
          </div>
          <p className="text-sm text-ink-soft">ঢাকার সময়</p>
        </div>}
      </Card>
      <Card className="grid content-start gap-3">
        <h2 className="text-lg font-bold">প্রিভিউ</h2>
        <p className="text-sm text-ink-soft">{audience === 'guest' ? 'সব গেস্ট' : 'সব শ্রোতা'} · {scheduled ? [date || 'তারিখ বাকি', hour + ':' + minute, period].join(' ') : 'এখন'}</p>
        {image && <img src={image} alt="বার্তার ছবি" className="max-h-64 w-full rounded-xl object-contain" />}
        <p className="whitespace-pre-wrap break-words">{message || 'এখানে বার্তা দেখা যাবে।'}</p>
        <p className="rounded-xl bg-surface-2 p-3 text-sm text-ink-soft">এখন কোনো বার্তা পাঠানো হবে না। সার্ভার ও নোটিফিকেশন সংযোগ পরে যোগ হবে।</p>
      </Card>
    </div>
  </>;
}
