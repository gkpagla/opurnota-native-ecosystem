'use client';

import { useEffect, useRef, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { getSupabase } from '@/src/lib/supabase';
import { Button, Card, Input, Notice, PageHeader, Textarea } from '@/src/ui/primitives';

type Popup = { audience: 'a' | 'b'; enabled: boolean; title: string; body: string };

const defaults: Popup[] = [
  { audience: 'a', enabled: true, title: 'আপনার জন্য ফ্রি সেশন!', body: 'আপনার জন্য ফ্রি সেশনের অফার চলছে।' },
  { audience: 'b', enabled: false, title: 'শ্রোতাদের জন্য বার্তা', body: '' },
];

export default function AppPopupsPage() {
  return <RequirePermission permission="notices.manage"><AppPopups /></RequirePermission>;
}

function AppPopups() {
  const [rows, setRows] = useState<Popup[]>([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { data, error } = await getSupabase().rpc('admin_app_popups');
        if (error) throw error;
        if (active) setRows(defaults.map(item => (data as Popup[]).find(row => row.audience === item.audience) ?? item));
      } catch {
        if (active) setError(true);
      }
    })();
    return () => { active = false; };
  }, []);

  return <div className="grid gap-3">
    <PageHeader title="অ্যাপ পপ-আপ" />
    {error && <Notice tone="danger">পপ-আপ সেটিংস লোড হয়নি।</Notice>}
    {rows.map(row => <PopupCard key={row.audience} initial={row} />)}
  </div>;
}

function PopupCard({ initial }: { initial: Popup }) {
  const [popup, setPopup] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const preview = useRef<HTMLDialogElement>(null);
  const guest = initial.audience === 'a';

  async function save() {
    const title = popup.title.trim();
    const body = popup.body.trim();
    if (busy || !title || !body) return;
    setBusy(true);
    setMessage('');
    try {
      const { error } = await getSupabase().rpc('admin_save_app_popup', {
        p_audience: popup.audience, p_enabled: popup.enabled, p_title: title, p_body: body,
      });
      if (error) throw error;
      setFailed(false);
      setMessage('সেভ হয়েছে।');
    } catch {
      setFailed(true);
      setMessage('সেভ করা যায়নি।');
    } finally {
      setBusy(false);
    }
  }

  return <Card className="grid gap-3">
    <h2 className="font-bold">{guest ? 'গেস্ট অ্যাপ' : 'শ্রোতা অ্যাপ'}</h2>
    {guest && <p className="text-sm text-ink-soft">ফ্রি অফার চলাকালীন দেখাবে। নিজস্ব লেখা সেভ করার আগে অফারের স্বয়ংক্রিয় বার্তা দেখাবে।</p>}
    <form className="grid gap-3" onSubmit={event => { event.preventDefault(); void save(); }}>
      <label className="flex items-center gap-2"><input type="checkbox" checked={popup.enabled} onChange={event => setPopup({ ...popup, enabled: event.target.checked })} /> পপ-আপ চালু</label>
      <label className="grid gap-1">শিরোনাম<Input required maxLength={120} value={popup.title} onChange={event => setPopup({ ...popup, title: event.target.value })} /></label>
      <label className="grid gap-1">বার্তা<Textarea required maxLength={1000} rows={4} value={popup.body} onChange={event => setPopup({ ...popup, body: event.target.value })} /></label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !popup.title.trim() || !popup.body.trim()}>সেভ করুন</Button>
        <Button type="button" variant="secondary" disabled={!popup.title.trim() || !popup.body.trim()} onClick={() => preview.current?.showModal()}>টেস্ট প্রিভিউ</Button>
      </div>
    </form>
    {message && <p role={failed ? 'alert' : 'status'}>{message}</p>}
    <dialog ref={preview} aria-label="পপ-আপ প্রিভিউ" className="m-auto w-[min(90vw,26rem)] rounded-xl bg-neutral-700 p-5 text-white backdrop:bg-black/70">
      <h3 className="text-lg font-bold">{popup.title}</h3>
      <p className="mt-3 whitespace-pre-wrap break-words">{popup.body}</p>
      <form method="dialog" className="mt-4 text-right"><Button type="submit" variant="secondary">বুঝেছি</Button></form>
    </dialog>
  </Card>;
}
