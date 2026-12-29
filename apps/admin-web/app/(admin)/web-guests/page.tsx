'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { dhakaTime } from '@/src/lib/format';
import { useAdminSession } from '@/src/lib/admin-session';
import { getSupabase, isMissingFunction } from '@/src/lib/supabase';
import { Badge, Button, Card, EmptyState, Notice, PageHeader, Stat } from '@/src/ui/primitives';

/** public.admin_web_guests (live-sql/77_web_guests_admin.sql). Web visitors who got an automatic Guest account. */
interface DeviceInfo { model?: string; os?: string; os_version?: string; browser?: string; browser_version?: string; screen?: string; mobile?: boolean; stuck?: string; country?: string; region?: string; city?: string; net?: string }
interface GuestCall { media: 'audio' | 'video'; at: string; seconds: number; listener: string | null }
interface GuestRow {
  user_id: string; joined_at: string; ip: string | null; browser_id: string | null; fp: string | null; info: DeviceInfo | null;
  status: 'blocked' | 'used' | 'none'; reason: string | null; by_joined_at: string | null; by_info: DeviceInfo | null;
  calls: GuestCall[]; no_device?: boolean; ends?: { at: string; end: string; trail: string }[]; registered_name: string | null; registered_at: string | null;
}
interface TapRow { at: string; media: 'audio' | 'video'; reason: string; ip: string | null; browser_id: string | null; fp: string | null; info: DeviceInfo | null }
interface Result { day: string; tap_fails?: number; tap_rows?: TapRow[]; opens?: number; unique_opens?: number; visitors: number; called: number; blocked: number; registered: number; rows: GuestRow[] }

const PAGE = 30;
const TAP_REASON: Record<string, string> = {
  mic_missing: 'এই ব্রাউজারে মাইকের সুবিধাই নেই',
  mic_refused: 'মাইকের অনুমতি দেয়নি বা বন্ধ করা ছিল',
  mic_timeout: 'অনুমতির বক্সে কোনো উত্তর দেয়নি (৪৫ সেকেন্ড)',
};
const END_TEXT: Record<string, string> = {
  remote_quit: 'অপর পক্ষ (শ্রোতা) কলের চ্যানেল ছেড়ে গেছে',
  remote_signal: 'অপর পক্ষ কল কেটেছে (কাটার সংকেত এসেছে)',
  remote: 'অপর পক্ষ কল শেষ করেছে',
  closed: 'সার্ভারে কল বন্ধ হয়েছে',
  deadline: 'সময়সীমা পার হয়েছে',
  lost: 'সংযোগ বিচ্ছিন্ন হয়েছে',
  nobody: 'কেউ কল ধরেনি',
  setup_timeout: 'কল সংযুক্ত হয়নি (৩৫ সেকেন্ড)',
  join_failed: 'কলের মিডিয়া সংযোগ হয়নি',
  other: 'অন্য কারণ',
};
const REASON: Record<string, string> = {
  same_browser: 'এই ফোনের একই ব্রাউজার আজ আগে ফ্রি মিনিট নিয়েছে',
  same_phone_ip: 'একই মডেলের ফোন ও একই ইন্টারনেট থেকে আজ আগে ফ্রি মিনিট নেওয়া হয়েছে',
  ip_cap: 'এই ইন্টারনেট থেকে আজকের সীমা পূর্ণ',
  daily_cap: 'আজকের মোট ফ্রি কলের সীমা পূর্ণ',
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
  const [day, setDay] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<Result | null>(null);
  const [problem, setProblem] = useState<'missing' | 'failed' | null>(null);
  const [tick, setTick] = useState(0);
  // Reads only when the page opens, the day/page changes, or Refresh is pressed. No timer.
  useEffect(() => {
    let alive = true;
    setData(null);
    void getSupabase().rpc('admin_web_guests', { p_day: day, p_offset: offset }).then(({ data: d, error }) => {
      if (!alive) return;
      setProblem(isMissingFunction(error) ? 'missing' : error ? 'failed' : null);
      setData(!error && d && typeof d === 'object' ? (d as Result) : null);
    });
    return () => { alive = false; };
  }, [day, offset, tick]);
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
    const skip = res.skipped_in_call ? ` (${res.skipped_in_call} জন এখন কলে আছে, তাদের বাদ দেওয়া হয়েছে)` : '';
    setDone({ tone: 'ok', text: res.reset ? `${res.reset} জন গেস্টকে আজকের ফ্রি মিনিট আবার দেওয়া হয়েছে।${skip}` : `কাউকে ফেরত দেওয়ার মতো পাওয়া যায়নি।${skip}` });
    setTick((t) => t + 1);
  }, []);
  const go = useCallback((by: number) => { if (data) { setDay(shiftDay(data.day, by)); setOffset(0); } }, [data]);

  return (
    <>
      <PageHeader title="ওয়েব গেস্ট" description="opurnota.app-এ রেজিস্ট্রেশন ছাড়া যারা ১ মিনিট ফ্রি কল করেছে বা করতে এসেছে।" />
      {problem === 'missing' && <Notice tone="warn" title="এখনও চালু হয়নি">ওয়েব গেস্ট তালিকার SQL এই ডাটাবেসে নেই।</Notice>}
      {problem === 'failed' && <Notice tone="danger">তালিকা লোড করা যায়নি।</Notice>}
      <div className="mt-3 flex items-center gap-2">
        <Button variant="ghost" className="min-w-10 px-3" disabled={!data} onClick={() => go(-1)} aria-label="আগের দিন">‹</Button>
        <p className="flex-1 text-center text-sm font-bold text-ink">{data ? data.day : '…'}</p>
        <Button variant="ghost" className="min-w-10 px-3" disabled={!data} onClick={() => go(1)} aria-label="পরের দিন">›</Button>
        <Button variant="ghost" onClick={() => setTick((t) => t + 1)}>রিফ্রেশ</Button>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="col-span-2"><Stat label="পেজ খুলেছে (আলাদা ব্রাউজার)" value={data ? (data.unique_opens ?? '—') : '—'} hint={data && data.opens ? `মোট ${data.opens} বার খুলেছে` : 'নতুন ভার্সন চালু হওয়ার পর থেকে গোনা শুরু'} /></div>
        <Stat label="কল বাটন চেপেছে" value={data ? data.visitors + (data.tap_fails ?? 0) : '—'} />
        <Stat label="কল করল" value={data ? data.called : '—'} />
        <Stat label="রেজিস্ট্রেশন করল" value={data ? data.registered : '—'} />
        <Stat label="ফ্রি বন্ধ হলো" value={data ? data.blocked : '—'} />
      </div>
      {done && <div className="mt-3"><Notice tone={done.tone}>{done.text}</Notice></div>}
      {canReset && data && data.rows.some((r) => r.status !== 'none') && (
        <Card className="mt-3 grid gap-2 !p-4 text-sm">
          <p className="font-semibold text-ink">আজকের ওয়েব গেস্টদের ফ্রি মিনিট আবার দিন</p>
          <p className="text-xs text-ink-soft">যারা আজকের ফ্রি মিনিট নিয়েছে বা আটকে গেছে, সবাই আবার ১ মিনিট ফ্রি কল পাবে। রেজিস্টার্ড ইউজারের কিছু বদলাবে না।</p>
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
      ) : data.rows.length === 0 && !(data.tap_rows ?? []).length ? (
        <EmptyState>এই দিনে কোনো ওয়েব গেস্ট নেই।</EmptyState>
      ) : (
        <ul className="mt-3 grid gap-3">
          {data.rows.map((r) => (
            <li key={r.user_id}>
              <Card className="grid gap-2 !p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-ink">{dhakaTime(r.joined_at)}</b>
                  {r.status === 'blocked' && <Badge tone="danger">ফ্রি বন্ধ</Badge>}
                  {r.status === 'used' && <Badge tone="ok">ফ্রি মিনিট নিয়েছে</Badge>}
                  {r.status === 'none' && r.info?.stuck === 'mic' && <Badge tone="danger">মাইক চালু হয়নি</Badge>}
                  {r.status === 'none' && r.info?.stuck !== 'mic' && <Badge>{r.calls.length === 0 ? 'কল শুরু হয়নি' : 'কল হয়েছে'}</Badge>}
                  {r.registered_at && <Badge tone="ok">রেজিস্ট্রেশন করেছে</Badge>}
                </div>
                <p className="text-ink">{r.no_device ? 'ডিভাইসের তথ্য নেই (মাইকের আগেই থেমেছে)' : deviceText(r.info)}</p>
                {areaText(r.info) && <p className="text-xs text-ink-soft">আনুমানিক এলাকা: {areaText(r.info)}</p>}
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
          ))}
        </ul>
      )}
      {data && (data.tap_rows ?? []).length > 0 && offset === 0 && (
        <div className="mt-3 grid gap-3">
          <h2 className="text-base font-bold text-ink">অ্যাকাউন্ট তৈরির আগেই আটকেছে ({data.tap_fails})</h2>
          <p className="text-xs text-ink-soft">কল বাটন চেপেছে, কিন্তু মাইক না পাওয়ায় অ্যাকাউন্টই তৈরি হয়নি (বেশিরভাগ Facebook-এর ব্রাউজার)।</p>
          {(data.tap_rows ?? []).map((t, i) => (
            <Card key={i} className="grid gap-2 !p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <b className="text-ink">{dhakaTime(t.at)}</b>
                <Badge tone="danger">{t.media === 'video' ? 'ভিডিও' : 'অডিও'} · মাইক পায়নি</Badge>
              </div>
              <p className="text-ink">{deviceText(t.info)}</p>
              {areaText(t.info) && <p className="text-xs text-ink-soft">আনুমানিক এলাকা: {areaText(t.info)}</p>}
              <p className="font-semibold text-ink">{TAP_REASON[t.reason] ?? t.reason}</p>
              <p className="text-xs text-ink-soft">IP {t.ip ?? '—'} · ব্রাউজার ID {shortId(t.browser_id)}</p>
            </Card>
          ))}
        </div>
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
