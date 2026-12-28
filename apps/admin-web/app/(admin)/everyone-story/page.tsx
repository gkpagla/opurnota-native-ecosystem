'use client';

import { useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { getSupabase } from '@/src/lib/supabase';
import { Button, Card, Notice, PageHeader, Switch } from '@/src/ui/primitives';

export default function StorySettings() {
  return <RequirePermission permission="settings.manage"><Allowance /></RequirePermission>;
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
