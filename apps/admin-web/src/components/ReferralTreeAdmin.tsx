'use client';
import { ReasonShortcuts } from '../ui/ReasonDialog';
import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from './AdminShell';
import { useAdminSession } from '../lib/admin-session';
import { getSupabase } from '../lib/supabase';
import { dhakaTime, taka } from '../lib/format';
import { Button, Card, Input, Notice, PageHeader } from '../ui/primitives';

type Settings = { enabled: boolean; indirect_enabled: boolean; direct_bps: number; indirect_bps: number; expense_per_minute_paisa: number; budget_paisa: number | null };
type Entry = { id: string; nickname: string; amount_paisa: number; status: string; level: number; created_at: string };
type Report = { tree: { id: string; nickname: string; parent: string; role: string }[]; settings: Settings; entries: Entry[]; members: number; held_paisa: number; released_paisa: number };
export function ReferralTreeAdmin() { return <RequirePermission permission="rewards.read"><Panel /></RequirePermission>; }
function Panel() {
 const { can } = useAdminSession();
 const [report, setReport] = useState<Report>();
 const [settings, setSettings] = useState<Settings>();
 const [offset, setOffset] = useState(0);
 const [reason, setReason] = useState('');
 const [error, setError] = useState('');
 const [message, setMessage] = useState('');
 const [search, setSearch] = useState('');
 const [busy, setBusy] = useState(false);
 const manage = can('rewards.manage');
 const load = useCallback(async () => {
  const { data, error } = await getSupabase().rpc('admin_referral_tree_report', { p_offset: offset });
  if (error) { setError('রেফারেলের তথ্য পাওয়া যায়নি। ব্যাকএন্ড চালু আছে কি না যাচাই করুন।'); return; }
  const result = data as Report; setReport(result); setSettings(current => current ?? result.settings);
 }, [offset]);
 useEffect(() => { void load(); }, [load]);
 const run = async (action: () => PromiseLike<{ error: unknown; data: unknown }>) => {
  if (busy || !manage || reason.trim().length < 5) return;
  setBusy(true); setError(''); setMessage('');
  try { const result = await action(); if (result.error) throw result.error; setMessage('পরিবর্তন সংরক্ষণ হয়েছে।'); await load(); }
  catch { setError('কাজটি সম্পন্ন হয়নি। অনুমতি, বাজেট, KYC ও কমিশনের অবস্থা যাচাই করুন।'); }
  finally { setBusy(false); }
 };
 const save = () => {
  if (!settings) return;
  void run(() => getSupabase().rpc('admin_referral_tree_settings', {
   p_enabled: settings.enabled, p_indirect: settings.indirect_enabled, p_direct_bps: settings.direct_bps,
   p_indirect_bps: settings.indirect_bps, p_expense: settings.expense_per_minute_paisa,
   p_budget: settings.budget_paisa, p_reason: reason.trim(),
  }));
 };
 return <div className="grid gap-4">
  <PageHeader title="রেফারেল ও আয়" description="দুই স্তরের কমিশন, বাজেট ও অনুমোদন" />
  {error && <Notice tone="danger">{error}</Notice>}{message && <Notice>{message}</Notice>}
  <Card><p className="font-bold">বর্তমান অবস্থা — {report?.settings.enabled ? 'চালু' : 'বন্ধ'}</p><p>পরোক্ষ কমিশন — {report?.settings.indirect_enabled ? 'চালু' : 'বন্ধ'}</p><p>যুক্ত সদস্য {report?.members ?? 0} · অপেক্ষায় {taka(report?.held_paisa ?? 0)} · ওয়ালেটে যোগ হয়েছে {taka(report?.released_paisa ?? 0)}</p></Card>
  {settings && <Card><div className="grid gap-4">
   <label><input type="checkbox" checked={settings.enabled} disabled={!manage || busy} onChange={e => setSettings({ ...settings, enabled: e.target.checked })} /> রেফারেল চালু</label>
   <label><input type="checkbox" checked={settings.indirect_enabled} disabled={!manage || busy} onChange={e => setSettings({ ...settings, indirect_enabled: e.target.checked })} /> পরোক্ষ কমিশন চালু</label>
   <div className="grid gap-3 sm:grid-cols-2">
    <label>প্রত্যক্ষ কমিশন (%)<Input type="number" min="0" max="5" step="0.01" value={settings.direct_bps / 100} disabled={!manage || busy} onChange={e => setSettings({ ...settings, direct_bps: Math.round(Number(e.target.value) * 100) })} /></label>
    <label>পরোক্ষ কমিশন (%)<Input type="number" min="0" max="1" step="0.01" value={settings.indirect_bps / 100} disabled={!manage || busy} onChange={e => setSettings({ ...settings, indirect_bps: Math.round(Number(e.target.value) * 100) })} /></label>
    <label>প্রতি পেইড মিনিটের সরাসরি খরচ (৳)<Input type="number" min="0" step="0.01" value={settings.expense_per_minute_paisa / 100} disabled={!manage || busy} onChange={e => setSettings({ ...settings, expense_per_minute_paisa: Math.round(Number(e.target.value) * 100) })} /></label>
    <label>ঐচ্ছিক মোট বাজেট (৳) · ফাঁকা রাখলে সীমা নেই<Input type="number" min="0" step="0.01" value={settings.budget_paisa === null ? '' : settings.budget_paisa / 100} disabled={!manage || busy} onChange={e => setSettings({ ...settings, budget_paisa: e.target.value === '' ? null : Math.round(Number(e.target.value) * 100) })} /></label>
   </div>
   <Notice>পুরোনো রেফারেল পুরস্কার চালু থাকলে নতুন মডেল চালু হবে না। রেফারেল আজীবন। একই সেশনে দুই পক্ষের পূর্ণ নিট আয়ের ওপর কমিশন হবে।</Notice>
   <ReasonShortcuts reasons={["রেফারেল সেটিংস হালনাগাদ", "যোগ্য সেশনের হিসাব যাচাই", "রেফারেল যাচাই সম্পন্ন"]} value={reason} onSelect={setReason} disabled={busy} />
   <label>পরিবর্তন বা অনুমোদনের কারণ<Input value={reason} minLength={5} maxLength={500} onChange={e => setReason(e.target.value)} /></label>
   <Button disabled={!manage || busy || reason.trim().length < 5} onClick={save}>সেটিংস সংরক্ষণ করুন</Button>
   <Button disabled={!manage || busy || reason.trim().length < 5} onClick={() => void run(() => getSupabase().rpc('admin_referral_tree_accrue', { p_reason: reason.trim() }))}>সম্পন্ন সেশনের কমিশন হিসাব করুন</Button>
   <p className="text-sm">প্রতি ৫ মিনিটে স্বয়ংক্রিয় হিসাব হয়। চাইলে এই বাটনেও হিসাব করতে পারবেন। সম্পূর্ণ শেষ হওয়া সর্বোচ্চ ২০০টি যোগ্য সেশন একবারে হিসাব হবে। নতুন হিসাব যাচাইয়ের অপেক্ষায় থাকবে।</p>
  </div></Card>}
  <Card><h2 className="font-bold">রেফারেল ট্রি</h2><Input aria-label="সদস্য খুঁজুন" placeholder="সদস্য বা রেফারারের নাম লিখুন" value={search} onChange={e => setSearch(e.target.value)} /><div className="grid gap-2">{(report?.tree ?? []).filter(m => (m.nickname+' '+m.parent).toLowerCase().includes(search.toLowerCase())).map(m => <p key={m.id}>{m.parent} → {m.nickname} · {m.role === 'a' ? 'গেস্ট' : 'শ্রোতা'}</p>)}{report?.tree.length === 0 && <p>এখনো কোনো সদস্য যুক্ত হননি।</p>}</div></Card>
  <Card><h2 className="font-bold">কমিশনের ইতিহাস</h2><div className="grid gap-3">{(report?.entries ?? []).slice(0,50).map(entry => <div key={entry.id} className="border-b py-3">
   <p className="font-semibold">{entry.nickname} · {taka(entry.amount_paisa)}</p><p>{dhakaTime(entry.created_at)} · {entry.level === 1 ? 'প্রত্যক্ষ' : 'পরোক্ষ'} · {entry.status === 'held' ? 'অপেক্ষায়' : entry.status === 'released' ? 'ওয়ালেটে যোগ হয়েছে' : 'বাতিল'}</p>
   {entry.status === 'held' && manage && <div className="mt-2 flex flex-wrap gap-2"><Button disabled={busy || reason.trim().length < 5} onClick={() => void run(() => getSupabase().rpc('admin_referral_tree_review', { p_id: entry.id, p_approve: true, p_reason: reason.trim() }))}>অনুমোদন ও ওয়ালেটে যোগ</Button><Button disabled={busy || reason.trim().length < 5} onClick={() => void run(() => getSupabase().rpc('admin_referral_tree_review', { p_id: entry.id, p_approve: false, p_reason: reason.trim() }))}>বাতিল</Button></div>}
  </div>)}{report?.entries.length === 0 && <p>এখনো কমিশন নেই।</p>}</div>
  <div className="mt-4 flex gap-2"><Button disabled={offset === 0 || busy} onClick={() => setOffset(Math.max(0,offset-50))}>আগের পাতা</Button><Button disabled={!report || report.entries.length <= 50 || busy} onClick={() => setOffset(offset+50)}>পরের পাতা</Button></div></Card>
 </div>;
}
