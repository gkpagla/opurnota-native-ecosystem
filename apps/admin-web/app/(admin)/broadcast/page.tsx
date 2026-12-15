'use client';

import { useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { Badge, Button, Card, Field, Input, Notice, PageHeader, Select, Stat, Textarea } from '@/src/ui/primitives';
import { cancelBroadcast, createBroadcast, getBroadcastSettings, listBroadcasts, setBroadcastSettings, type BroadcastRow, type BroadcastSettings } from '@/src/lib/broadcast';

export default function BroadcastPage() {
  return <RequirePermission permission="notices.manage"><Broadcast /></RequirePermission>;
}

function Broadcast() {
  const [audience, setAudience] = useState<'guest' | 'listener'>('guest');
  const [message, setMessage] = useState('');
  const [title, setTitle] = useState('');
  const [image, setImage] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [settings, setSettings] = useState<BroadcastSettings | null>(null);
  const [gap, setGap] = useState('60');
  const [rows, setRows] = useState<BroadcastRow[]>([]);
  const [missing, setMissing] = useState(false);

  async function refresh() {
    const [s, l] = await Promise.all([getBroadcastSettings(), listBroadcasts()]);
    if (s.state === 'missing') { setMissing(true); return; }
    if (s.state === 'ok') { setSettings(s.data); setGap(String(s.data.minGapMinutes)); }
    if (l.state === 'ok') setRows(l.data);
  }
  useEffect(() => { void refresh(); }, []);

  function scheduledIso(): string | null | 'danger' {
    if (!scheduled) return null;
    if (!date) return 'danger';
    const bn = (v: string) => v.replace(/[০-৯]/g, d => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
    let h = Number(bn(hour)) % 12; if (period === 'PM') h += 12;
    return new Date(`${date}T${String(h).padStart(2, '0')}:${bn(minute)}:00+06:00`).toISOString();
  }
  async function send() {
    const at = scheduledIso();
    if (at === 'danger') { setNote({ tone: 'danger', text: 'তারিখ দিন।' }); return; }
    setBusy(true); setNote(null);
    const r = await createBroadcast({ audience, title, body: message, imageUrl: '', scheduledAt: at, reason });
    setBusy(false);
    if (r.state === 'ok') { setNote({ tone: 'ok', text: at ? 'সময়সূচি করা হয়েছে।' : 'পাঠানো হয়েছে।' }); setMessage(''); setTitle(''); setReason(''); void refresh(); }
    else setNote({ tone: 'danger', text: r.state === 'missing' ? 'সার্ভারে ব্রডকাস্ট এখনো নেই।' : r.message });
  }
  async function saveSettings(enabled: boolean) {
    if (!reason.trim()) { setNote({ tone: 'danger', text: 'কারণ লিখুন।' }); return; }
    const r = await setBroadcastSettings(enabled, Number(gap) || 0, reason);
    setNote(r.state === 'ok' ? { tone: 'ok', text: 'সেটিং সংরক্ষিত।' } : { tone: 'danger', text: r.state === 'error' ? r.message : 'পাওয়া যায়নি' });
    void refresh();
  }
  async function cancel(id: string) {
    if (!reason.trim()) { setNote({ tone: 'danger', text: 'বাতিলের কারণ লিখুন।' }); return; }
    const r = await cancelBroadcast(id, reason);
    setNote(r.state === 'ok' ? { tone: 'ok', text: 'বাতিল হয়েছে।' } : { tone: 'danger', text: r.state === 'error' ? r.message : 'পাওয়া যায়নি' });
    void refresh();
  }
  const [scheduled, setScheduled] = useState(false);
  const [date, setDate] = useState('');
  const [hour, setHour] = useState('১২');
  const [minute, setMinute] = useState('০০');
  const [period, setPeriod] = useState('AM');

  useEffect(() => () => { if (image) URL.revokeObjectURL(image); }, [image]);

  return <>
    <PageHeader title="ব্রডকাস্ট" description="সব অতিথি বা সব শ্রোতাকে নোটিফিকেশন পাঠান। বন্ধ থাকা অ্যাপেও পৌঁছায়।" />
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="grid content-start gap-4">
        <Field label="প্রাপক">
          <Select value={audience} onChange={e => setAudience(e.target.value as 'guest' | 'listener')}>
            <option value="guest">সব অতিথি</option>
            <option value="listener">সব শ্রোতা</option>
          </Select>
        </Field>
        <Field label="শিরোনাম"><Input maxLength={60} value={title} onChange={e => setTitle(e.target.value)} /></Field>
        <Field label="বার্তা"><Textarea rows={5} maxLength={300} value={message} onChange={e => setMessage(e.target.value)} placeholder="বার্তা লিখুন" /></Field>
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
        <Field label="কারণ (অডিট লগে যাবে)"><Input value={reason} onChange={e => setReason(e.target.value)} /></Field>
        <Button disabled={busy || !title.trim() || !message.trim() || !reason.trim() || !settings?.enabled} onClick={() => void send()}>{scheduled ? 'সময়সূচি করুন' : 'এখনই পাঠান'}</Button>
        {settings && !settings.enabled && <p className="text-sm text-ink-soft">ব্রডকাস্ট বন্ধ আছে। নিচের সেটিং থেকে চালু করুন।</p>}
        {note && <Notice tone={note.tone}>{note.text}</Notice>}
      </Card>
      <Card className="grid content-start gap-3">
        <h2 className="text-lg font-bold">প্রিভিউ</h2>
        <p className="text-sm text-ink-soft">{audience === 'guest' ? 'সব অতিথি' : 'সব শ্রোতা'} · {scheduled ? [date || 'তারিখ বাকি', hour + ':' + minute, period].join(' ') : 'এখন'}</p>
        <p className="font-bold">{title || 'শিরোনাম'}</p>
        <p className="whitespace-pre-wrap break-words">{message || 'এখানে বার্তা দেখা যাবে।'}</p>
      </Card>
      <Card className="grid content-start gap-3">
        <h2 className="text-lg font-bold">সেটিং</h2>
        {missing && <Notice tone="danger">সার্ভারে ব্রডকাস্ট মাইগ্রেশন এখনো নেই।</Notice>}
        {settings && <div className="grid grid-cols-2 gap-3">
          <Stat label="গেস্ট ডিভাইস" value={settings.guestDevices} /><Stat label="শ্রোতা ডিভাইস" value={settings.listenerDevices} />
        </div>}
        <Field label="দুই ব্রডকাস্টের মধ্যে ন্যূনতম বিরতি (মিনিট)"><Input inputMode="numeric" value={gap} onChange={e => setGap(e.target.value.replace(/\D/g, ''))} /></Field>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => void saveSettings(true)}>চালু করুন</Button>
          <Button variant="secondary" onClick={() => void saveSettings(false)}>বন্ধ করুন</Button>
        </div>
        <p className="text-sm text-ink-soft">সেটিং বদলাতে বাঁ দিকের "কারণ" ঘর পূরণ করুন।</p>
      </Card>
      <Card className="grid content-start gap-3">
        <h2 className="text-lg font-bold">পাঠানো ও সময়সূচি</h2>
        {rows.length === 0 && <p className="text-sm text-ink-soft">এখনো কিছু নেই।</p>}
        {rows.map(r => <div key={r.id} className="grid gap-1 rounded-xl border border-line p-3">
          <div className="flex items-center justify-between gap-2"><b>{r.title}</b><Badge>{r.status}</Badge></div>
          <p className="text-sm text-ink-soft">{r.audience === 'guest' ? 'সব অতিথি' : 'সব শ্রোতা'} · {new Date(r.scheduled_at).toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka' })} · সফল {r.sent_count} · ব্যর্থ {r.failed_count}</p>
          {r.status === 'scheduled' && <Button variant="secondary" onClick={() => void cancel(r.id)}>বাতিল</Button>}
        </div>)}
      </Card>
    </div>
  </>;
}

