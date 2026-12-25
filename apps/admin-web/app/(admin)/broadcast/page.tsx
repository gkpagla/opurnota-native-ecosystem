'use client';

import { ReasonShortcuts } from '@/src/ui/ReasonDialog';
import Link from 'next/link';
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
    const bn = (v: string) => v;
    let h = Number(bn(hour)) % 12; if (period === 'PM') h += 12;
    return new Date(`${date}T${String(h).padStart(2, '0')}:${bn(minute)}:00+06:00`).toISOString();
  }
  async function send() {
    const at = scheduledIso();
    if (at === 'danger') { setNote({ tone: 'danger', text: 'Enter a date.' }); return; }
    setBusy(true); setNote(null);
    const r = await createBroadcast({ audience, title, body: message, imageUrl: '', scheduledAt: at, reason });
    setBusy(false);
    if (r.state === 'ok') { setNote({ tone: 'ok', text: at ? 'Scheduled.' : 'Sent.' }); setMessage(''); setTitle(''); setReason(''); void refresh(); }
    else setNote({ tone: 'danger', text: r.state === 'missing' ? 'The broadcast is not on the server yet.' : r.message });
  }
  async function saveSettings(enabled: boolean) {
    if (!reason.trim()) { setNote({ tone: 'danger', text: 'Enter a reason.' }); return; }
    const r = await setBroadcastSettings(enabled, Number(gap) || 0, reason);
    setNote(r.state === 'ok' ? { tone: 'ok', text: 'Setting saved.' } : { tone: 'danger', text: r.state === 'error' ? r.message : 'Not found' });
    void refresh();
  }
  async function cancel(id: string) {
    if (!reason.trim()) { setNote({ tone: 'danger', text: 'Enter a cancellation reason.' }); return; }
    const r = await cancelBroadcast(id, reason);
    setNote(r.state === 'ok' ? { tone: 'ok', text: 'Cancelled.' } : { tone: 'danger', text: r.state === 'error' ? r.message : 'Not found' });
    void refresh();
  }
  const [scheduled, setScheduled] = useState(false);
  const [date, setDate] = useState('');
  const [hour, setHour] = useState('12');
  const [minute, setMinute] = useState('00');
  const [period, setPeriod] = useState('AM');

  useEffect(() => () => { if (image) URL.revokeObjectURL(image); }, [image]);

  return <>
    <PageHeader title="Broadcast" description="Send a notification to all Guests or all Listeners. It reaches apps that are closed too." />
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="grid content-start gap-4">
        <Field label="Recipient">
          <Select value={audience} onChange={e => setAudience(e.target.value as 'guest' | 'listener')}>
            <option value="guest">All Guests</option>
            <option value="listener">All Listeners</option>
          </Select>
        </Field>
        <Field label="Title"><Input maxLength={60} value={title} onChange={e => setTitle(e.target.value)} /></Field>
        <Field label="Message"><Textarea rows={5} maxLength={300} value={message} onChange={e => setMessage(e.target.value)} placeholder="Write a message" /></Field>
        <Field label="Schedule">
          <Select value={scheduled ? 'later' : 'now'} onChange={e => setScheduled(e.target.value === 'later')}>
            <option value="now">Now</option><option value="later">Later</option>
          </Select>
        </Field>
        {scheduled && <div className="grid gap-3">
          <Field label="Date"><Input type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Hour"><Select value={hour} onChange={e => setHour(e.target.value)}>
              {Array.from({ length: 12 }, (_, i) => String(i + 1)).map(n => <option key={n}>{n}</option>)}
            </Select></Field>
            <Field label="Minute"><Select value={minute} onChange={e => setMinute(e.target.value)}>
              {Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0')).map(n => <option key={n}>{n}</option>)}
            </Select></Field>
            <Field label="AM/PM"><Select value={period} onChange={e => setPeriod(e.target.value)}><option>AM</option><option>PM</option></Select></Field>
          </div>
          <p className="text-sm text-ink-soft">Dhaka time</p>
        </div>}
        <ReasonShortcuts reasons={["অ্যাপের খবর জানানো হচ্ছে", "ব্রডকাস্ট সেটিংস হালনাগাদ", "নির্ধারিত বার্তা আর পাঠাতে হবে না"]} value={reason} onSelect={setReason} disabled={busy} />
        <Field label="Reason (goes to the audit log)"><Input value={reason} onChange={e => setReason(e.target.value)} /></Field>
        <Button disabled={busy || !title.trim() || !message.trim() || !reason.trim() || !settings?.enabled} onClick={() => void send()}>{scheduled ? 'Schedule' : 'Send now'}</Button>
        {settings && !settings.enabled && <p className="text-sm text-ink-soft">Broadcast is off. Turn it on from the setting below.</p>}
        {note && <Notice tone={note.tone}>{note.text}</Notice>}
      </Card>
      <Card className="grid content-start gap-3">
        <h2 className="text-lg font-bold">Preview</h2>
        <p className="text-sm text-ink-soft">{audience === 'guest' ? 'All Guests' : 'All Listeners'} · {scheduled ? [date || 'Date pending', hour + ':' + minute, period].join(' ') : 'Now'}</p>
        <p className="font-bold">{title || 'Title'}</p>
        <p className="whitespace-pre-wrap break-words">{message || 'Messages will appear here.'}</p>
      </Card>
      <Card className="grid content-start gap-3">
        <h2 className="text-lg font-bold">Setting</h2>
        {missing && <Notice tone="danger">The broadcast migration is not on the server yet.</Notice>}
        {settings && <div className="grid grid-cols-2 gap-3">
          <Stat label="Guest device" value={settings.guestDevices} /><Stat label="Listener device" value={settings.listenerDevices} />
        </div>}
        <Field label="Minimum gap between two broadcasts (minutes)"><Input inputMode="numeric" value={gap} onChange={e => setGap(e.target.value.replace(/\D/g, ''))} /></Field>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => void saveSettings(true)}>Turn on</Button>
          <Button variant="secondary" onClick={() => void saveSettings(false)}>Turn off</Button>
        </div>
        <p className="text-sm text-ink-soft">To change settings use the left "Reason" Fill in the field.</p>
      </Card>
      <Card className="grid content-start gap-3">
        <h2 className="text-lg font-bold">Send and schedule</h2>
        {rows.length === 0 && <p className="text-sm text-ink-soft">Nothing yet.</p>}
        {rows.map(r => <div key={r.id} className="grid gap-1 rounded-xl border border-line p-3">
          <div className="flex items-center justify-between gap-2"><b>{r.title}</b><Badge>{r.status}</Badge></div>
          <p className="text-sm text-ink-soft">{r.audience === 'guest' ? 'All Guests' : 'All Listeners'} · {new Date(r.scheduled_at).toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka' })} · succeeded {r.sent_count} · failed {r.failed_count}</p>
          {r.status === 'scheduled' && <Button variant="secondary" onClick={() => void cancel(r.id)}>Cancel</Button>}
        </div>)}
      </Card>
      <Card className="grid content-start gap-3">
        <h2 className="text-lg font-bold">ইনবক্স মেসেজ</h2>
        <p className="text-sm text-ink-soft">সব Guest বা সব Listener-এর ইনবক্সে একটি টেক্সট পাঠান।</p>
        <Link href="/broadcast/inbox" className="font-bold text-brand underline">Open page</Link>
      </Card>
    </div>
  </>;
}

