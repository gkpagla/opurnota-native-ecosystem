'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from './AdminShell';
import { useAdminSession } from '../lib/admin-session';
import { dhakaTime, taka } from '../lib/format';
import { getSupabase, isMissingFunction } from '../lib/supabase';
import { ReasonDialog } from '../ui/ReasonDialog';
import { Badge, Button, Card, EmptyState, Field, Input, Notice, PageHeader, Stat, Switch } from '../ui/primitives';
import { useKeptState } from '../lib/nav';

type Settings = { enabled: boolean; rate_bps: number; claim_days: number };
type Overview = { settings: Settings; today_paisa: number; month_paisa: number; total_paisa: number; links: number; guests: number; listeners: number; errors: number };
type LinkRow = { user_id: string; user_name: string; user_role: 'a' | 'b'; referrer_id: string; referrer_name: string; referrer_role: 'a' | 'b'; via: string; created_at: string; bonus_paisa: number };
type BonusRow = { id: string; created_at: string; paisa: number; platform_paisa: number; reversed_paisa: number; reversed_reason: string | null; referred_role: 'a' | 'b'; referrer_name: string | null; referred_name: string | null };

const role = (r: string) => (r === 'b' ? 'শ্রোতা' : 'গেস্ট');
const via = (v: string) => (v === 'admin' ? 'অ্যাডমিন' : v === 'menu' ? 'মেনু থেকে' : 'লিংক থেকে');
const errorText = (e: { message?: string } | null) => {
  const m = e?.message ?? '';
  if (m.includes('refer_invalid_code')) return 'কোডটি সঠিক নয়।';
  if (m.includes('refer_own_code')) return 'নিজেকে রেফারার করা যায় না।';
  if (m.includes('refer_guest_code_for_listener')) return 'গেস্টের কোড শ্রোতার রেফারে চলবে না।';
  if (m.includes('refer_circular')) return 'এতে চক্র তৈরি হয় (দুজন দুজনকে এনেছে)।';
  if (m.includes('reason_required')) return 'কারণ লিখুন (কমপক্ষে ৫ অক্ষর)।';
  if (m.includes('already_reversed')) return 'এই বোনাস আগেই ফেরত নেওয়া হয়েছে।';
  return 'কাজটি সম্পন্ন হয়নি।';
};

export function ReferSystem() { return <RequirePermission permission="rewards.read"><Panel /></RequirePermission>; }

function Panel() {
  const { can } = useAdminSession();
  const manage = can('rewards.manage');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [bonuses, setBonuses] = useState<BonusRow[]>([]);
  const [search, setSearch] = useKeptState('search', '');
  const [problem, setProblem] = useState<'missing' | 'failed' | null>(null);
  const [message, setMessage] = useState('');
  const [rate, setRate] = useState('10');
  const [enabled, setEnabled] = useState(true);
  const [dialog, setDialog] = useState<null | { kind: 'settings' } | { kind: 'edit'; row: LinkRow } | { kind: 'reverse'; row: BonusRow }>(null);
  const [newCode, setNewCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState('');

  const load = useCallback(async () => {
    const db = getSupabase();
    const [o, l, b] = await Promise.all([db.rpc('admin_refer_overview'), db.rpc('admin_refer_links', { p_search: search || null, p_offset: 0 }), db.rpc('admin_refer_bonuses', { p_offset: 0 })]);
    if (o.error) { setProblem(isMissingFunction(o.error) ? 'missing' : 'failed'); return; }
    setProblem(null);
    const ov = o.data as Overview;
    setOverview(ov); setRate(String(ov.settings.rate_bps / 100)); setEnabled(ov.settings.enabled);
    setLinks(Array.isArray(l.data) ? (l.data as LinkRow[]) : []);
    setBonuses(Array.isArray(b.data) ? (b.data as BonusRow[]) : []);
  }, [search]);
  useEffect(() => { void load(); }, [load]);

  async function confirm(reason: string) {
    if (!dialog) return;
    setBusy(true); setDialogError('');
    const db = getSupabase();
    const result = dialog.kind === 'settings'
      ? await db.rpc('admin_refer_settings', { p_enabled: enabled, p_rate_bps: Math.round(Number(rate) * 100), p_reason: reason })
      : dialog.kind === 'edit'
        ? await db.rpc('admin_refer_set', { p_user: dialog.row.user_id, p_code: newCode.trim(), p_reason: reason })
        : await db.rpc('admin_refer_reverse', { p_bonus: dialog.row.id, p_reason: reason });
    setBusy(false);
    if (result.error) { setDialogError(errorText(result.error)); return; }
    setDialog(null); setNewCode(''); setMessage('সংরক্ষণ হয়েছে। অডিট লগে লেখা হয়েছে।');
    await load();
  }

  const rateNumber = Number(rate);
  const rateOk = Number.isFinite(rateNumber) && rateNumber >= 0 && rateNumber <= 50;

  return (
    <>
      <PageHeader title="রেফার সিস্টেম" description="একজনকে আনলে আজীবন। প্রতিটি পেইড সেশনের পর প্ল্যাটফর্মের আয়ের একটি অংশ রেফারারের ওয়ালেটে যায়। ইউজার নিজে রেফার বদলাতে পারে না। ভুল হলে শুধু এখান থেকে সংশোধন হয়।" />
      {problem === 'missing' && <Notice tone="warn" title="এখনো সেট আপ হয়নি">রেফার সিস্টেমের SQL (live-sql/54) এই ডাটাবেসে নেই।</Notice>}
      {problem === 'failed' && <Notice tone="danger">তথ্য পাওয়া যায়নি।</Notice>}
      {message && <Notice tone="primary">{message}</Notice>}
      {overview && <div className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="আজ বোনাস" value={taka(overview.today_paisa)} />
          <Stat label="এই মাস" value={taka(overview.month_paisa)} />
          <Stat label="মোট বোনাস" value={taka(overview.total_paisa)} />
          <Stat label="রেফারে যুক্ত" value={`${overview.links} জন`} hint={`গেস্ট ${overview.guests} · শ্রোতা ${overview.listeners}`} />
        </div>
        {overview.errors > 0 && <Notice tone="warn" title="কিছু বোনাস দেওয়া যায়নি">গত ৭ দিনে {overview.errors}টি। কল বা বিলিং এতে আটকায়নি। refer.errors টেবিল দেখুন।</Notice>}
        <Card className="grid gap-4 p-5">
          <h2 className="font-bold">সেটিংস</h2>
          <div className="flex items-center gap-3"><Switch checked={enabled} onChange={setEnabled} label="রেফার চালু" disabled={!manage} /><span className="font-semibold">{enabled ? 'চালু' : 'বন্ধ'}</span></div>
          <Field label="বোনাসের হার (%)" hint="প্রতিটি পেইড সেশনে প্ল্যাটফর্মের আয়ের এই অংশ রেফারার পান। ইউজারকে প্ল্যাটফর্মের আয় দেখানো হয় না।">
            <Input type="number" min="0" max="50" step="0.5" value={rate} onChange={(e) => setRate(e.target.value)} disabled={!manage} />
          </Field>
          <Button disabled={!manage || !rateOk} onClick={() => setDialog({ kind: 'settings' })}>সংরক্ষণ করুন</Button>
        </Card>
        <Card className="grid gap-3 p-5">
          <h2 className="font-bold">কে কাকে এনেছেন</h2>
          <Input placeholder="নাম, ফোন বা ৬ ডিজিট কোড দিয়ে খুঁজুন" value={search} onChange={(e) => setSearch(e.target.value)} />
          {links.length === 0 ? <EmptyState>কোনো রেফার নেই।</EmptyState> : <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-left text-ink-soft"><th className="p-2">এনেছেন</th><th className="p-2">এসেছেন</th><th className="p-2">তারিখ</th><th className="p-2">কীভাবে</th><th className="p-2">এ পর্যন্ত বোনাস</th><th /></tr></thead>
            <tbody>{links.slice(0, 50).map((l) => <tr key={l.user_id} className="border-t border-line">
              <td className="p-2">{l.referrer_name} <Badge>{role(l.referrer_role)}</Badge></td>
              <td className="p-2">{l.user_name} <Badge>{role(l.user_role)}</Badge></td>
              <td className="p-2">{dhakaTime(l.created_at)}</td><td className="p-2">{via(l.via)}</td><td className="p-2 font-semibold">{taka(l.bonus_paisa)}</td>
              <td className="p-2">{manage && <Button onClick={() => { setNewCode(''); setDialogError(''); setDialog({ kind: 'edit', row: l }); }}>সংশোধন</Button>}</td>
            </tr>)}</tbody></table></div>}
        </Card>
        <Card className="grid gap-3 p-5">
          <h2 className="font-bold">বোনাসের হিসাব (শুধু অ্যাডমিন দেখে)</h2>
          {bonuses.length === 0 ? <EmptyState>এখনো কোনো বোনাস হয়নি।</EmptyState> : <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-left text-ink-soft"><th className="p-2">সময়</th><th className="p-2">পেয়েছেন</th><th className="p-2">কার সেশন</th><th className="p-2">প্ল্যাটফর্মের আয়</th><th className="p-2">বোনাস</th><th /></tr></thead>
            <tbody>{bonuses.slice(0, 50).map((b) => <tr key={b.id} className="border-t border-line">
              <td className="p-2">{dhakaTime(b.created_at)}</td><td className="p-2">{b.referrer_name}</td>
              <td className="p-2">{b.referred_name} <Badge>{role(b.referred_role)}</Badge></td>
              <td className="p-2">{taka(b.platform_paisa)}</td>
              <td className="p-2 font-semibold">{b.reversed_paisa > 0 ? <span title={b.reversed_reason ?? ''}>ফেরত নেওয়া হয়েছে</span> : taka(b.paisa)}</td>
              <td className="p-2">{manage && b.reversed_paisa === 0 && <Button onClick={() => { setDialogError(''); setDialog({ kind: 'reverse', row: b }); }}>ফেরত নিন</Button>}</td>
            </tr>)}</tbody></table></div>}
          <p className="text-xs text-ink-soft">সেশন বাতিল বা টাকা ফেরত হলে এখান থেকে সেই বোনাস ফেরত নিন। রেফারারের ওয়ালেটে যা আছে ততটুকুই কাটা যায়।</p>
        </Card>
      </div>}
      <ReasonDialog
        open={dialog !== null}
        title={dialog?.kind === 'settings' ? 'রেফার সেটিংস বদলান' : dialog?.kind === 'edit' ? 'রেফারার সংশোধন' : 'বোনাস ফেরত নিন'}
        summary={dialog?.kind === 'settings' ? `${enabled ? 'চালু' : 'বন্ধ'} · হার ${rate}%` : dialog?.kind === 'edit' ? <div className="grid gap-2">
          <p>{dialog.row.user_name}-এর বর্তমান রেফারার: {dialog.row.referrer_name}</p>
          <Field label="নতুন রেফারারের ৬ ডিজিট কোড (ফাঁকা রাখলে রেফার সরে যাবে)"><Input value={newCode} onChange={(e) => setNewCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" /></Field>
          <p className="text-xs">আগের বোনাস যেমন আছে থাকবে। নতুন রেফার শুধু পরের সেশন থেকে কাজ করবে।</p></div>
          : dialog?.kind === 'reverse' ? `${dialog.row.referrer_name}-এর ${taka(dialog.row.paisa)} বোনাস ফেরত নেওয়া হবে।` : ''}
        reasons={['ভুল রেফার যুক্ত হয়েছিল', 'সেশন ফেরত হয়েছে', 'ভুয়া অ্যাকাউন্ট ধরা পড়েছে', 'হার পরিবর্তন']}
        confirmLabel="নিশ্চিত করুন" busy={busy} error={dialogError}
        onConfirm={(reason) => void confirm(reason)} onClose={() => setDialog(null)}
      />
    </>
  );
}
