'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { getSupabase } from '@/src/lib/supabase';
import { Button, Card, Notice, PageHeader, Switch } from '@/src/ui/primitives';

export default function StorySettings() {
  return <RequirePermission permission="settings.manage"><Allowance /><AdminChat /></RequirePermission>;
}

type StoryMessage = { id: string; body: string; sent_at: string; sender: string; nickname: string; role: 'a' | 'b' | 'admin' };

/** Read the group and write in it as "অ্যাডমিন". No charge, no daily limit. */
function AdminChat() {
  const [rows, setRows] = useState<StoryMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const pending = useRef<{ id: string; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const { data, error } = await getSupabase().rpc('admin_story_feed');
      if (error) throw new Error(error.message);
      setRows((data?.messages ?? []) as StoryMessage[]);
      setLoaded(true);
    } catch {
      setNote({ ok: false, text: 'গ্রুপের মেসেজ লোড করা যায়নি।' });
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30000);
    return () => clearInterval(timer);
  }, [load]);

  async function send() {
    const text = draft.trim();
    if (!text || busy) return;
    if (pending.current?.text !== text) pending.current = { id: crypto.randomUUID(), text };
    setBusy(true);
    setNote(null);
    try {
      const { error } = await getSupabase().rpc('admin_story_send', { p_id: pending.current.id, p_body: text });
      if (error) throw new Error(error.message);
      pending.current = null;
      setDraft('');
      await load();
    } catch {
      setNote({ ok: false, text: 'পাঠানো যায়নি। আবার চেষ্টা করুন।' });
    } finally {
      setBusy(false);
    }
  }

  const ordered = [...rows].reverse();
  const time = (iso: string) => new Date(iso).toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  return (
    <Card className="mt-4 grid max-w-lg gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold">গ্রুপে অ্যাডমিনের মেসেজ</h2>
        <Button variant="secondary" onClick={() => void load()}>রিফ্রেশ</Button>
      </div>
      <p className="text-sm text-ink-soft">এখানে লিখলে মেসেজটি “অ্যাডমিন” নামে গ্রুপে যাবে। এতে কোনো চার্জ কাটে না। প্রতিটি পেমেন্টের সারাংশও এখানে নিজে থেকে আসে।</p>
      <div className="grid max-h-96 gap-2 overflow-y-auto rounded-2xl border border-line bg-surface p-3">
        {!loaded && <p className="text-sm text-ink-soft">লোড হচ্ছে…</p>}
        {loaded && ordered.length === 0 && <p className="text-sm text-ink-soft">গত ৭ দিনে কোনো মেসেজ নেই।</p>}
        {ordered.map(m => (
          <div key={m.id} className="grid gap-1 rounded-xl bg-surface-2 p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-soft">
              <span className="font-bold text-ink">{m.nickname}</span>
              {m.role === 'admin' && <span className="rounded-full bg-primary px-2 py-0.5 font-bold text-on-primary">Admin</span>}
              {m.role === 'a' && <span>Guest</span>}
              {m.role === 'b' && <span>শ্রোতা</span>}
              <span>{time(m.sent_at)}</span>
            </div>
            <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
          </div>
        ))}
      </div>
      <textarea value={draft} rows={3} maxLength={1000} disabled={busy} placeholder="মেসেজ লিখুন…"
        className="rounded-xl border border-line bg-surface p-3"
        onChange={event => { setDraft(event.target.value); setNote(null); }} />
      <Button disabled={busy || !draft.trim()} onClick={() => void send()}>{busy ? 'পাঠানো হচ্ছে…' : 'পাঠান'}</Button>
      {note && <Notice tone={note.ok ? 'ok' : 'danger'}>{note.text}</Notice>}
    </Card>
  );
}

function Allowance() {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  async function sync(limit?: number) {
    setBusy(true);
    setMessage('');
    try {
      const { data, error } = await getSupabase().rpc('admin_story_limit', { p_limit: limit ?? null });
      if (error) throw new Error(error.message);
      setValue(data == null ? '' : String(data));
      setFailed(false);
      if (limit !== undefined) setMessage('দৈনিক লিমিট সেভ হয়েছে।');
    } catch {
      setFailed(true);
      setMessage(limit === undefined ? 'লিমিট লোড করা যায়নি।' : 'সেভ করা যায়নি।');
    } finally {
      setBusy(false);
    }
  }

  const [on, setOn] = useState<boolean | null>(null);
  const [onMsg, setOnMsg] = useState('');
  async function toggle(next?: boolean) {
    setOnMsg('');
    const { data, error } = await getSupabase().rpc('admin_story_enabled', { p_enabled: next ?? null });
    if (error) { setOnMsg('সুইচ বদলানো যায়নি।'); return; }
    setOn(Boolean(data));
    if (next !== undefined) setOnMsg(next ? 'গ্রুপ চ্যাট চালু হয়েছে।' : 'গ্রুপ চ্যাট বন্ধ হয়েছে।');
  }

  const [guestOn, setGuestOn] = useState<boolean | null>(null);
  async function toggleGuest(next?: boolean) {
    setOnMsg('');
    const { data, error } = await getSupabase().rpc('admin_story_guest_enabled', { p_enabled: next ?? null });
    if (error) { setOnMsg('সুইচ বদলানো যায়নি।'); return; }
    setGuestOn(Boolean(data));
    if (next !== undefined) setOnMsg(next ? 'গেস্টদের গ্রুপ চ্যাট চালু হয়েছে।' : 'গেস্টদের গ্রুপ চ্যাট বন্ধ হয়েছে।');
  }

  useEffect(() => { void sync(); void toggle(); void toggleGuest(); }, []);

  return (
    <>
      <PageHeader title="সবাই মিলে গল্প" description="প্রত্যেক শ্রোতার জন্য দৈনিক গ্রুপ চ্যাটের ফ্রি মেসেজ নির্ধারণ করুন।" />
      <Card className="mb-4 grid max-w-lg gap-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-ink">গ্রুপ চ্যাট চালু/বন্ধ</p>
            <p className="text-sm text-ink-soft">বন্ধ করলে অ্যাপে গ্রুপ চ্যাট লুকাবে ও নতুন মেসেজ যাবে না। পুরনো মেসেজ থাকবে।</p>
          </div>
          <Switch label="গ্রুপ চ্যাট" checked={on === true} disabled={on === null} onChange={next => void toggle(next)} />
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-line pt-3">
          <div>
            <p className="font-semibold text-ink">গেস্টদের জন্য গ্রুপ চ্যাট</p>
            <p className="text-sm text-ink-soft">বন্ধ করলে গেস্ট হোমে গ্রুপ চ্যাট দেখাবে না ও মেসেজ দিতে পারবে না। শ্রোতাদের চলবে।</p>
          </div>
          <Switch label="গেস্টদের গ্রুপ চ্যাট" checked={guestOn === true} disabled={guestOn === null} onChange={next => void toggleGuest(next)} />
        </div>
        {onMsg && <Notice tone={onMsg.includes('যায়নি') ? 'danger' : 'ok'}>{onMsg}</Notice>}
      </Card>
      <Card className="grid max-w-lg gap-4">
        <label className="grid gap-2">
          দৈনিক ফ্রি SMS
          <input type="number" min="0" step="1" value={value} disabled={busy}
            className="rounded-xl border border-line bg-surface p-3"
            onChange={event => { setValue(event.target.value); setMessage(''); }} />
        </label>
        <p className="text-sm text-ink-soft">প্রথমবার সেভ করলে গ্রুপ চ্যাট চালু হবে। ০ দিলে প্রথম মেসেজ থেকেই শ্রোতার নিয়মিত চার্জ কাটবে।</p>
        <Button disabled={busy || !/^\d+$/.test(value) || Number(value) > 2147483647}
          onClick={() => void sync(Number(value))}>সেভ করুন</Button>
        {message && <Notice tone={failed ? 'danger' : 'ok'}>{message}</Notice>}
      </Card>
    </>
  );
}
