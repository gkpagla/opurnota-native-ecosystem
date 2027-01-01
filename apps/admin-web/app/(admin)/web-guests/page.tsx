'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { dhakaTime } from '@/src/lib/format';
import { useAdminSession } from '@/src/lib/admin-session';
import { getSupabase, isMissingFunction } from '@/src/lib/supabase';
import { Badge, Button, Card, EmptyState, Notice, PageHeader, Stat } from '@/src/ui/primitives';
import { useKeptState } from '@/src/lib/nav';

/** public.admin_web_guests (live-sql/83_web_taps_guests_split.sql). Website visitors (not registered = "অতিথি"): connected calls and taps that did not connect, in one list. */
interface DeviceInfo { model?: string; os?: string; os_version?: string; browser?: string; browser_version?: string; screen?: string; mobile?: boolean; stuck?: string; country?: string; region?: string; city?: string; net?: string }
interface Visit { at: string; seconds: number | null; steps: string[]; last: string | null }
interface VisitRow extends Visit { ip: string | null; browser_id: string | null; info: DeviceInfo | null }
interface GuestCall { media: 'audio' | 'video'; at: string; seconds: number; listener: string | null }
interface GuestRow {
  user_id: string; joined_at: string; ip: string | null; browser_id: string | null; fp: string | null; info: DeviceInfo | null;
  status: 'blocked' | 'used' | 'none'; reason: string | null; by_joined_at: string | null; by_info: DeviceInfo | null;
  calls: GuestCall[]; visit?: Visit | null; tap?: { outcome: string | null; ms: number | null; at: string; media: 'audio' | 'video' } | null; no_device?: boolean; ends?: { at: string; end: string; trail: string }[]; registered_name: string | null; registered_at: string | null;
}
interface TapRow { at: string; media: 'audio' | 'video'; reason: string; outcome?: string; ms?: number | null; legacy?: boolean; visit?: Visit | null; ip: string | null; browser_id: string | null; fp: string | null; info: DeviceInfo | null }
interface Result { day: string; visits?: number; visit_known?: number; visit_avg?: number | null; visit_rows?: VisitRow[]; taps?: number; tap_fails?: number; tap_rows?: TapRow[]; opens?: number; unique_opens?: number; visitors: number; called: number; blocked: number; registered: number; rows: GuestRow[] }

const PAGE = 30;
/** Why a tap did not become a call. "আন্দাজ" = an estimate from how fast the answer came: the server cannot know for sure. */
const TAP: Record<string, { badge: string; tone?: 'ok' | 'danger'; text: string }> = {
  left: { badge: 'ছেড়ে চলে গেছে', tone: 'danger', text: 'সেশন বাটন চেপে মাইকের বক্সে উত্তর না দিয়েই পেজ ছেড়ে গেছে (আন্দাজ)।' },
  pending: { badge: 'এইমাত্র চেপেছে', text: 'মাইকের উত্তরের অপেক্ষায় আছে বা মাত্র চেপেছে।' },
  mic_instant: { badge: 'মাইক সঙ্গে সঙ্গে নাকচ', tone: 'danger', text: 'এক সেকেন্ডের কম সময়ে নাকচ হয়েছে: সম্ভবত ফোন বা Facebook নিজেই মাইক আটকে দিয়েছে, কোনো বক্স দেখায়নি (আন্দাজ, নিশ্চিত নয়)।' },
  mic_blocked: { badge: 'মাইকে "না" চেপেছে', tone: 'danger', text: 'কিছুক্ষণ পরে নাকচ হয়েছে: সম্ভবত ব্যক্তি নিজেই বক্সে "Block" চেপেছে (আন্দাজ, নিশ্চিত নয়)।' },
  mic_denied_before: { badge: 'আগে থেকেই ব্লক', tone: 'danger', text: 'এই সাইটের মাইক ব্রাউজারে আগে থেকেই বন্ধ করা ছিল।' },
  mic_timeout: { badge: 'বক্সে উত্তর দেয়নি', tone: 'danger', text: 'মাইকের অনুমতির বক্সে ১০ সেকেন্ডে কোনো উত্তর দেয়নি।' },
  mic_missing: { badge: 'মাইকের সুবিধা নেই', tone: 'danger', text: 'এই ব্রাউজারে মাইকের সুবিধাই নেই।' },
  mic_refused: { badge: 'মাইক পায়নি', tone: 'danger', text: 'মাইকের অনুমতি দেয়নি বা বন্ধ করা ছিল।' },
  error: { badge: 'সেশন শুরু হয়নি', tone: 'danger', text: 'সেশন শুরু করতে সমস্যা হয়েছে (সার্ভার বা নেটওয়ার্ক)।' },
  call: { badge: 'সেশন শুরু করেছে', tone: 'ok', text: 'মাইক পেয়েছে, সেশন শুরু করেছে।' },
};
const tapInfo = (outcome: string | null | undefined) => TAP[outcome ?? ''] ?? { badge: 'অজানা', text: outcome ?? '' };
const secs = (ms: number | null | undefined) => (ms && ms >= 200 ? ` (বক্স দেখানোর ${(ms / 1000).toFixed(1)} সেকেন্ড পরে নাকচ)` : '');
/** What the visitor did on the page (reported once when they left or hid the page). No typed text, only these fixed steps. */
const STEP: Record<string, string> = {
  audio: 'অডিও সেশন বাটন', video: 'ভিডিও সেশন বাটন', mic_ok: 'মাইক পেয়েছে', mic_fail: 'মাইক পায়নি', connected: 'সেশন সংযুক্ত হয়েছে', call_end: 'সেশন শেষ',
  register: 'রেজিস্ট্রেশন বাটন', login: 'লগইন বাটন',
};
const LAST: Record<string, string> = { landing: 'শুরুর পাতায়', mic: 'মাইকের ধাপে', call: 'সেশনের ধাপে', after_call: 'সেশনের পরে', register: 'রেজিস্ট্রেশন পাতায়', login: 'লগইন পাতায়' };
function visitText(v: Visit | null | undefined): { stay: string; did: string; left: string } | null {
  if (!v) return null;
  if (v.seconds === null || v.seconds === undefined) return { stay: 'কতক্ষণ ছিল: জানা নেই', did: '', left: 'কোথায় ছেড়েছে: জানা নেই (ব্রাউজার ছাড়ার খবর পাঠায়নি)' };
  const stay = v.seconds >= 60 ? `${Math.floor(v.seconds / 60)} মিনিট ${v.seconds % 60} সেকেন্ড` : `${v.seconds} সেকেন্ড`;
  const did = v.steps.length ? v.steps.map((x) => STEP[x] ?? x).join(' → ') : 'কিছুই চাপেনি';
  return { stay: `পেজে ছিল: ${stay}`, did: `কী করেছে: ${did}`, left: `ছেড়েছে: ${LAST[v.last ?? ''] ?? '—'}` };
}
function VisitLines({ v }: { v: Visit | null | undefined }) {
  const t = visitText(v);
  if (!t) return null;
  return (
    <div className="rounded-xl bg-surface-2 px-3 py-2 text-xs text-ink-soft">
      <p className="font-semibold text-ink">{t.stay}</p>
      {t.did && <p>{t.did}</p>}
      <p>{t.left}</p>
    </div>
  );
}
const END_TEXT: Record<string, string> = {
  remote_quit: 'অপর পক্ষ (শ্রোতা) সেশনের চ্যানেল ছেড়ে গেছে',
  remote_signal: 'অপর পক্ষ সেশন কেটেছে (কাটার সংকেত এসেছে)',
  remote: 'অপর পক্ষ সেশন শেষ করেছে',
  closed: 'সার্ভারে সেশন বন্ধ হয়েছে',
  deadline: 'সময়সীমা পার হয়েছে',
  lost: 'সংযোগ বিচ্ছিন্ন হয়েছে',
  nobody: 'কেউ সেশন গ্রহণ করেনি',
  setup_timeout: 'সেশন সংযুক্ত হয়নি (৩৫ সেকেন্ড)',
  join_failed: 'সেশনের মিডিয়া সংযোগ হয়নি',
  other: 'অন্য কারণ',
};
const REASON: Record<string, string> = {
  same_browser: 'এই ফোনের একই ব্রাউজার আজ আগে ফ্রি মিনিট নিয়েছে',
  same_phone_ip: 'একই মডেলের ফোন ও একই ইন্টারনেট থেকে আজ আগে ফ্রি মিনিট নেওয়া হয়েছে',
  ip_cap: 'এই ইন্টারনেট থেকে আজকের সীমা পূর্ণ',
  daily_cap: 'আজকের মোট ফ্রি সেশনের সীমা পূর্ণ',
};

function deviceText(i: DeviceInfo | null): string {
  if (!i) return 'পুরনো তথ্য – মডেল জানা নেই';
  const os = [i.os, i.os_version].filter(Boolean).join(' ');
  const br = [i.browser, i.browser_version].filter(Boolean).join(' ');
  const main = [i.model || (i.mobile === false ? 'কম্পিউটার' : ''), os].filter(Boolean).join(' · ');
  return [main || 'মডেল জানা নেই', br, i.screen].filter(Boolean).join(' · ');
}
function areaText(i: DeviceInfo | null): string {
  if (!i) return '';
  return [i.city, i.region, i.country].filter((x, n, a) => x && a.indexOf(x) === n).join(', ') + (i.net ? ` · ${i.net}` : '');
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const shortId = (s: string | null) => (s ? s.slice(0, 8) : '—');
function shiftDay(day: string, by: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

export default function WebGuestsPage() {
  return <RequirePermission permission="users.read"><WebGuests /></RequirePermission>;
}

function WebGuests() {
  const { can } = useAdminSession();
  const [ask, setAsk] = useState<string | null>(null); // 'all' or a guest id waiting for "yes"
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [day, setDay] = useKeptState<string | null>('day', null);
  const [offset, setOffset] = useKeptState('offset', 0);
  const [region, setRegion] = useKeptState('region', '');
  const [data, setData] = useState<Result | null>(null);
  const [problem, setProblem] = useState<'missing' | 'failed' | null>(null);
  const [tick, setTick] = useState(0);
  // Reads only when the page opens, the day/page changes, or Refresh is pressed. No timer.
  useEffect(() => {
    let alive = true;
    setData(null);
    void getSupabase().rpc('admin_web_guests', { p_day: day, p_offset: offset, p_region: region || null }).then(({ data: d, error }) => {
      if (!alive) return;
      setProblem(isMissingFunction(error) ? 'missing' : error ? 'failed' : null);
      setData(!error && d && typeof d === 'object' ? (d as Result) : null);
    });
    return () => { alive = false; };
  }, [day, offset, region, tick]);
  // One list: visitor accounts (calls that connected or stopped later) and taps that never got an account, newest first.
  type Item = { kind: 'acct'; at: string; r: GuestRow } | { kind: 'tap'; at: string; t: TapRow; i: number } | { kind: 'visit'; at: string; v: VisitRow; i: number };
  const items = useMemo<Item[]>(() => {
    if (!data) return [];
    const all: Item[] = [
      ...data.rows.map((r): Item => ({ kind: 'acct', at: r.joined_at, r })),
      ...(offset === 0 ? (data.tap_rows ?? []).map((t, i): Item => ({ kind: 'tap', at: t.at, t, i })) : []),
      ...(offset === 0 ? (data.visit_rows ?? []).map((v, i): Item => ({ kind: 'visit', at: v.at, v, i })) : []),
    ];
    return all.sort((x, y) => Date.parse(y.at) - Date.parse(x.at));
  }, [data, offset]);
  const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
  const canReset = can('users.manage') && data?.day === today;
  // Gives today's free minute back (live-sql/81): one guest, or every web guest of today. Server checks permission, skips guests in a call, and writes the audit log.
  const reset = useCallback(async (who: string) => {
    setBusy(true);
    const { data: r, error } = await getSupabase().rpc('admin_web_guest_free_reset', { p_user: who === 'all' ? null : who });
    setBusy(false);
    setAsk(null);
    if (error) {
      setDone({ tone: 'danger', text: isMissingFunction(error) ? 'এই সুবিধার SQL এখনও চালু হয়নি।' : /Permission|permission/.test(error.message) ? 'এই কাজের অনুমতি আপনার নেই।' : 'ফ্রি মিনিট ফেরত দেওয়া যায়নি। আবার চেষ্টা করুন।' });
      return;
    }
    const res = (r ?? {}) as { reset?: number; skipped_in_call?: number };
    const skip = res.skipped_in_call ? ` (${res.skipped_in_call} জন এখন সেশনে আছে, তাদের বাদ দেওয়া হয়েছে)` : '';
    setDone({ tone: 'ok', text: res.reset ? `${res.reset} জন গেস্টকে আজকের ফ্রি মিনিট আবার দেওয়া হয়েছে।${skip}` : `কাউকে ফেরত দেওয়ার মতো পাওয়া যায়নি।${skip}` });
    setTick((t) => t + 1);
  }, []);
  const go = useCallback((by: number) => { if (data) { setDay(shiftDay(data.day, by)); setOffset(0); } }, [data]);

  return (
    <>
      <PageHeader title="অতিথি" description="opurnota.app-এ রেজিস্ট্রেশন ছাড়া যারা সেশন বাটন চেপেছে, সেশন হয়েছে বা আটকে গেছে — সব একই তালিকায়, নতুন আগে। রেজিস্ট্রেশন করলে তারা গেস্ট তালিকায় যায়।" />
      {problem === 'missing' && <Notice tone="warn" title="এখনও চালু হয়নি">অতিথি তালিকার SQL এই ডাটাবেসে নেই।</Notice>}
      {problem === 'failed' && <Notice tone="danger">তালিকা লোড করা যায়নি।</Notice>}
      <div className="mt-3 flex items-center gap-2">
        <Button variant="ghost" className="min-w-10 px-3" disabled={!data} onClick={() => go(-1)} aria-label="আগের দিন">‹</Button>
        <p className="flex-1 text-center text-sm font-bold text-ink">{data ? data.day : '…'}</p>
        <Button variant="ghost" className="min-w-10 px-3" disabled={!data} onClick={() => go(1)} aria-label="পরের দিন">›</Button>
        <Button variant="ghost" onClick={() => setTick((t) => t + 1)}>রিফ্রেশ</Button>
      </div>
      <div role="group" aria-label="দেশ" className="mt-3 flex flex-wrap gap-2">
        {([['', 'সব'], ['bd', 'বাংলাদেশ'], ['out', 'বিদেশ']] as const).map(([value, label]) => (
          <button key={value} type="button" aria-pressed={region === value} onClick={() => { setRegion(value); setOffset(0); }}
            className={`rounded-xl border px-4 py-2 text-sm font-semibold ${region === value ? 'border-primary bg-primary/10 text-primary-ink' : 'border-line text-ink-soft'}`}>{label}</button>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="col-span-2"><Stat label="পেজ খুলেছে (আলাদা ব্রাউজার)" value={data ? (data.unique_opens ?? '—') : '—'} hint={data && data.opens ? `মোট ${data.opens} বার খুলেছে${data.visit_avg != null ? ` · গড় ${data.visit_avg} সেকেন্ড থেকেছে (${data.visit_known ?? 0}টির রিপোর্ট পাওয়া গেছে)` : ''}` : 'নতুন ভার্সন চালু হওয়ার পর থেকে গোনা শুরু'} /></div>
        <Stat label="সেশন বাটন চেপেছে" value={data ? (data.taps ?? data.visitors + (data.tap_fails ?? 0)) : '—'} />
        <Stat label="সেশন নিল" value={data ? data.called : '—'} />
        <Stat label="রেজিস্ট্রেশন করল" value={data ? data.registered : '—'} />
        <Stat label="ফ্রি বন্ধ হলো" value={data ? data.blocked : '—'} />
      </div>
      {done && <div className="mt-3"><Notice tone={done.tone}>{done.text}</Notice></div>}
      {canReset && data && data.rows.some((r) => r.status !== 'none') && (
        <Card className="mt-3 grid gap-2 !p-4 text-sm">
          <p className="font-semibold text-ink">আজকের অতিথিদের ফ্রি মিনিট আবার দিন</p>
          <p className="text-xs text-ink-soft">যারা আজকের ফ্রি মিনিট নিয়েছে বা আটকে গেছে, সবাই আবার ১ মিনিট ফ্রি সেশন পাবে। রেজিস্টার্ড ইউজারের কিছু বদলাবে না।</p>
          {ask === 'all' ? (
            <div className="flex gap-2">
              <Button variant="danger" className="flex-1" disabled={busy} onClick={() => void reset('all')}>{busy ? 'হচ্ছে…' : 'হ্যাঁ, সবাইকে দিন'}</Button>
              <Button variant="ghost" className="flex-1" disabled={busy} onClick={() => setAsk(null)}>না</Button>
            </div>
          ) : (
            <Button variant="secondary" onClick={() => { setAsk('all'); setDone(null); }}>সবাইকে আজকের ফ্রি আবার দিন</Button>
          )}
        </Card>
      )}
      {data === null ? (
        problem ? null : <p role="status" className="text-sm text-ink-soft">লোড হচ্ছে…</p>
      ) : items.length === 0 ? (
        <EmptyState>এই দিনে কোনো অতিথি নেই।</EmptyState>
      ) : (
        <ul className="mt-3 grid gap-3">
          {items.map((it) => it.kind === 'visit' ? (
            <li key={'v' + it.at + (it.v.browser_id ?? '') + it.i}>
              <Card className="grid gap-2 !p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-ink">{dhakaTime(it.v.at)}</b>
                  <Badge>{it.v.steps.some((x) => x === 'register' || x === 'login') ? 'পেজ খুলেছে · রেজিস্ট্রেশন/লগইনে গেছে' : 'পেজ খুলেছে · সেশন বাটন চাপেনি'}</Badge>
                </div>
                <p className="text-ink">{deviceText(it.v.info)}</p>
                {areaText(it.v.info) && <p className="text-xs text-ink-soft">আনুমানিক এলাকা: {areaText(it.v.info)}</p>}
                <VisitLines v={it.v} />
                <p className="text-xs text-ink-soft">IP {it.v.ip ?? '—'} · ব্রাউজার ID {shortId(it.v.browser_id)}</p>
              </Card>
            </li>
          ) : it.kind === 'tap' ? (
            <li key={'t' + it.at + (it.t.browser_id ?? '') + it.i}>
              <Card className="grid gap-2 !p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-ink">{dhakaTime(it.t.at)}</b>
                  <Badge tone={tapInfo(it.t.outcome ?? it.t.reason).tone}>{it.t.media === 'video' ? 'ভিডিও' : 'অডিও'} · {tapInfo(it.t.outcome ?? it.t.reason).badge}</Badge>
                </div>
                <p className="text-ink">{deviceText(it.t.info)}</p>
                {areaText(it.t.info) && <p className="text-xs text-ink-soft">আনুমানিক এলাকা: {areaText(it.t.info)}</p>}
                <p className="font-semibold text-ink">{tapInfo(it.t.outcome ?? it.t.reason).text}{it.t.outcome === 'mic_blocked' ? secs(it.t.ms) : ''}</p>
                <VisitLines v={it.t.visit} />
                <p className="text-xs text-ink-soft">অ্যাকাউন্ট তৈরি হয়নি · IP {it.t.ip ?? '—'} · ব্রাউজার ID {shortId(it.t.browser_id)}</p>
              </Card>
            </li>
          ) : (
            (() => { const r = it.r; return (
            <li key={'a' + r.user_id}>
              <Card className="grid gap-2 !p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-ink">{dhakaTime(r.joined_at)}</b>
                  {r.status === 'blocked' && <Badge tone="danger">ফ্রি বন্ধ</Badge>}
                  {r.status === 'used' && <Badge tone="ok">ফ্রি মিনিট নিয়েছে</Badge>}
                  {r.status === 'none' && r.tap?.outcome && r.tap.outcome !== 'call' && <Badge tone="danger">{tapInfo(r.tap.outcome).badge}</Badge>}
                  {r.status === 'none' && !(r.tap?.outcome && r.tap.outcome !== 'call') && r.info?.stuck === 'mic' && <Badge tone="danger">মাইক চালু হয়নি</Badge>}
                  {r.status === 'none' && !(r.tap?.outcome && r.tap.outcome !== 'call') && r.info?.stuck !== 'mic' && <Badge>{r.calls.length === 0 ? 'সেশন শুরু হয়নি' : 'সেশন হয়েছে'}</Badge>}
                  {r.registered_at && <Badge tone="ok">রেজিস্ট্রেশন করেছে</Badge>}
                </div>
                <p className="text-ink">{r.no_device ? 'ডিভাইসের তথ্য নেই (মাইকের আগেই থেমেছে)' : deviceText(r.info)}</p>
                {areaText(r.info) && <p className="text-xs text-ink-soft">আনুমানিক এলাকা: {areaText(r.info)}</p>}
                {r.tap?.outcome && r.tap.outcome !== 'call' && (
                  <p className="rounded-xl bg-surface-2 px-3 py-2 font-semibold text-ink">{tapInfo(r.tap.outcome).text}{r.tap.outcome === 'mic_blocked' ? secs(r.tap.ms) : ''}</p>
                )}
                {r.tap?.outcome === 'call' && r.tap.ms && r.tap.ms >= 1000 && <p className="text-xs text-ink-soft">মাইকের বক্সে উত্তর দিতে লেগেছে {(r.tap.ms / 1000).toFixed(1)} সেকেন্ড।</p>}
                <VisitLines v={r.visit} />
                <p className="text-xs text-ink-soft">IP {r.ip ?? '—'} · ব্রাউজার ID {shortId(r.browser_id)} · ফোন ছাপ {shortId(r.fp)}</p>
                {r.status === 'blocked' && (
                  <div className="rounded-xl bg-surface-2 p-3">
                    <p className="font-semibold text-ink">{REASON[r.reason ?? ''] ?? 'ডিভাইস চেকে বন্ধ'}</p>
                    {r.by_joined_at && (
                      <p className="mt-1 text-xs text-ink-soft">আগের গেস্ট: {dhakaTime(r.by_joined_at)} · {deviceText(r.by_info)}</p>
                    )}
                  </div>
                )}
                {r.calls.length > 0 && (
                  <ul className="grid gap-1">
                    {r.calls.map((c, i) => (
                      <li key={i} className="flex flex-wrap justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2">
                        <span>{c.media === 'video' ? 'ভিডিও' : 'অডিও'} · {dhakaTime(c.at)}</span>
                        <span className="text-ink-soft">{mmss(c.seconds)} মিনিট · {c.listener ?? 'শ্রোতা'}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {(r.ends ?? []).length > 0 && (
                  <ul className="grid gap-1">
                    {(r.ends ?? []).map((e, i) => (
                      <li key={i} className="rounded-xl bg-surface-2 px-3 py-2">
                        <p className="font-semibold text-ink">শেষ হওয়ার কারণ: {END_TEXT[e.end] ?? e.end} <span className="font-normal text-ink-soft">· {dhakaTime(e.at)}</span></p>
                        <p className="mt-1 break-words text-[11px] text-ink-soft">{e.trail}</p>
                      </li>
                    ))}
                  </ul>
                )}
                {canReset && r.status !== 'none' && (
                  ask === r.user_id ? (
                    <div className="flex gap-2">
                      <Button variant="danger" className="flex-1" disabled={busy} onClick={() => void reset(r.user_id)}>{busy ? 'হচ্ছে…' : 'হ্যাঁ, দিন'}</Button>
                      <Button variant="ghost" className="flex-1" disabled={busy} onClick={() => setAsk(null)}>না</Button>
                    </div>
                  ) : (
                    <Button variant="secondary" onClick={() => { setAsk(r.user_id); setDone(null); }}>আজকের ফ্রি আবার দিন</Button>
                  )
                )}
                {r.registered_at && (
                  <p className="text-xs text-ink-soft">পরে রেজিস্ট্রেশন: <b>{r.registered_name ?? '—'}</b> · {dhakaTime(r.registered_at)}</p>
                )}
              </Card>
            </li>
            ); })()
          ))}
        </ul>
      )}
      {data && (offset > 0 || data.rows.length >= PAGE) && (
        <div className="mt-3 flex gap-2">
          <Button variant="ghost" className="flex-1" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>আগের</Button>
          <Button variant="ghost" className="flex-1" disabled={data.rows.length < PAGE} onClick={() => setOffset(offset + PAGE)}>পরের</Button>
        </div>
      )}
    </>
  );
}
