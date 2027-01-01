'use client';

import { useEffect, useState } from 'react';
import { RequirePermission } from './AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { BackLink } from '@/src/lib/nav';
import { Button, Card, Notice, PageHeader, Switch, Textarea } from '@/src/ui/primitives';

type Settings = { enabled: boolean; body: string; updatedAt: string };

export function WelcomeMessage() {
  return <RequirePermission permission="support.manage"><Page /></RequirePermission>;
}

function Page() {
  const { can } = useAdminSession();
  const [saved, setSaved] = useState<Settings>();
  const [enabled, setEnabled] = useState(true);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function load() {
    const { data, error } = await getSupabase().rpc('admin_welcome_message');
    if (error || !data) { setError('স্বাগত বার্তা লোড হয়নি। SQL চালানো হয়েছে কি না দেখুন।'); return; }
    const s = data as Settings;
    setSaved(s); setEnabled(s.enabled); setBody(s.body); setError('');
  }
  useEffect(() => { void load(); }, []);

  async function save() {
    if (busy) return;
    if (count > 1000) { setError('লেখা ১০০০ অক্ষরের বেশি হয়েছে। ' + (count - 1000) + ' অক্ষর কমিয়ে আবার সেভ করুন।'); return; }
    if (enabled && !body.trim()) { setError('চালু রাখতে হলে বার্তার লেখা দিন।'); return; }
    setBusy(true); setError(''); setDone('');
    const { error } = await getSupabase().rpc('admin_set_welcome_message', { p_enabled: enabled, p_body: body });
    setBusy(false);
    if (error) { setError('সেভ করা যায়নি।'); return; }
    setDone('সেভ হয়েছে। এখন থেকে নতুন গেস্টরা এই বার্তা পাবে।');
    await load();
  }

  const count = [...body.trim()].length;
  const changed = saved && (saved.enabled !== enabled || saved.body !== body);
  const editable = can('support.manage');
  return <div className="grid gap-3">
    <PageHeader title="স্বাগত বার্তা" description="নতুন গেস্ট রেজিস্টার করলে সাপোর্ট চ্যাটে একবার এই বার্তা যায়।" />
    <BackLink fallback="/support" className="font-semibold text-primary-ink">← সাপোর্ট চ্যাটে ফিরুন</BackLink>
    {error && <Notice tone="danger">{error}</Notice>}
    {done && <Notice tone="ok">{done}</Notice>}
    {saved && <Card className="grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-bold">{enabled ? '● চালু আছে' : '○ বন্ধ আছে'}</p>
          <p className="text-sm text-ink-soft">বন্ধ থাকলে কেউ বার্তা পাবে না।</p>
        </div>
        <Switch checked={enabled} onChange={setEnabled} label="স্বাগত বার্তা চালু" disabled={!editable || busy} />
      </div>
      <label className="grid gap-1.5 text-sm font-semibold">বার্তার লেখা
        <Textarea rows={16} value={body} onChange={e => setBody(e.target.value)} disabled={!editable || busy} />
        <span className={count > 1000 ? 'text-xs font-semibold text-red-600' : 'text-xs font-normal text-ink-soft'}>{count} / ১০০০ অক্ষর{count > 1000 ? ' · অনেক বড়, ছোট করুন' : ''}</span>
      </label>
      <p className="text-xs text-ink-soft">পরিবর্তন শুধু পরে রেজিস্টার করা গেস্টদের জন্য। যাদের কাছে আগেই গেছে তাদেরটা বদলাবে না। শ্রোতা ও ওয়েবসাইটের ভিজিটর পাবে না।</p>
      {editable && <Button type="button" disabled={busy || !changed || count > 1000} onClick={() => void save()}>{busy ? 'সেভ হচ্ছে…' : 'সেভ করুন'}</Button>}
      <p className="text-xs text-ink-soft">সর্বশেষ পরিবর্তন: {dhakaTime(saved.updatedAt)}</p>
    </Card>}
  </div>;
}
