'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { dhakaTime, taka } from '@/src/lib/format';
import {
  loadSessionRows, minutes, minutesLabel, rangeFor, STAT_KINDS, STAT_TITLES, todayDhaka, useSessionStats,
  type PackageStat, type Period, type SessionRow, type SessionStats, type StatKind,
} from '@/src/lib/session-stats';
import { RefreshControl } from '@/src/components/RefreshControl';
import { BusyHoursBox } from '@/src/components/BusyHours';
import { Button, Card, EmptyState, Input, PageHeader, Stat } from '@/src/ui/primitives';
import { BackLink } from '../lib/nav';
import { useKeptState } from '../lib/nav';

function cardInfo(kind: StatKind, s: SessionStats | null): { value: string; hint: string } {
  if (!s) return { value: '—', hint: ' ' };
  if (kind === 'bonus') {
    return { value: taka(s.bonus.paisa), hint: `Refer ${taka(s.bonus.refer_paisa)} · Task ${taka(s.bonus.task_paisa)}` };
  }
  if (kind === 'free') return { value: minutesLabel(s.free.seconds), hint: `${s.free.guests} Guest · ${s.free.sessions} sessions` };
  const m = s[kind];
  const free = kind === 'friendly' ? '' : ` · free ${minutes(m.free_seconds)} min`;
  return { value: minutesLabel(m.seconds), hint: `${m.sessions} sessions${free}` };
}

/** The five "Today" cards on the dashboard. Loaded when the dashboard opens, not polled. */
export function SessionStatCards() {
  const { data, error } = useSessionStats({ from: todayDhaka(), to: todayDhaka() });
  return (
    <>
      {error && <p role="alert" className="mt-3 text-sm text-danger-ink">Today&apos;s session totals are not available yet.</p>}
      <div className="mt-3 grid grid-cols-2 gap-3">
        {STAT_KINDS.map(kind => {
          const info = cardInfo(kind, error ? null : data);
          return (
            <div key={kind} className={`min-w-0 rounded-2xl border border-line bg-surface-2 p-3 ${kind === 'bonus' ? 'col-span-2' : ''}`}>
              <h3 className="text-sm font-semibold text-ink-soft">Today {STAT_TITLES[kind]}</h3>
              <p className="my-1 text-2xl font-bold tabular-nums text-ink">{info.value}</p>
              <p className="min-h-4 text-xs text-ink-soft">{info.hint}</p>
              <Link href={`/live/stats/${kind}`} className="mt-1 block text-sm font-semibold text-primary-ink underline-offset-4 hover:underline">Details →</Link>
            </div>
          );
        })}
      </div>
      <BusyHoursBox />
    </>
  );
}

const PERIODS: Array<[Period, string]> = [['today', 'Today'], ['monthly', 'Monthly'], ['custom', 'Custom'], ['all', 'All']];

const NOTES: Record<StatKind, string> = {
  audio: 'Includes booked sessions and free minutes. Free minutes are estimated from session start and end time.',
  video: 'Includes booked sessions and free minutes. Free minutes are estimated from session start and end time.',
  friendly: 'Includes completed Session Package sessions in the selected period.',
  free: 'Free minutes are estimated from session start and end time, and a free session is also counted in Audio or Video. Sessions before 12 Dec 2026 may have no free mark.',
  bonus: 'Amounts are in taka, not minutes. Task rewards show ৳0 until Task rewards are paid.',
};

function fmtDate(value: string) {
  const d = new Date(value + 'T00:00:00+06:00');
  return Number.isNaN(d.getTime()) ? value : new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Dhaka' }).format(d);
}

export function SessionStatDetails({ kind }: { kind: StatKind }) {
  const today = todayDhaka();
  const [period, setPeriod] = useKeptState<Period>('period', 'today');
  const [from, setFrom] = useState(today.slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const range = rangeFor(period, from, to);
  const { data, error, loading, refresh, updatedAt } = useSessionStats(range);
  const [rows, setRows] = useState<SessionRow[]>([]);
  const [packages, setPackages] = useState<PackageStat[] | null>(null);
  const [total, setTotal] = useState(0);
  const [listBusy, setListBusy] = useState(true);
  const [listError, setListError] = useState(false);
  const key = range ? `${range.from}|${range.to}` : 'none';

  useEffect(() => {
    let alive = true;
    setRows([]); setPackages(null); setTotal(0); setListError(false);
    if (!range) { setListBusy(false); return; }
    setListBusy(true);
    loadSessionRows(kind, range, 0)
      .then(r => { if (alive) { setRows(r.rows); setPackages(r.packages ?? null); setTotal(r.total); } })
      .catch(() => { if (alive) setListError(true); })
      .finally(() => { if (alive) setListBusy(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, kind]);

  async function more() {
    if (!range) return;
    setListBusy(true);
    try { const r = await loadSessionRows(kind, range, rows.length); setRows(old => [...old, ...r.rows]); setTotal(r.total); setListError(false); }
    catch { setListError(true); } finally { setListBusy(false); }
  }
  function pickMonth(value: string) {
    if (!/^\d{4}-\d{2}$/.test(value)) return;
    const y = Number(value.slice(0, 4)); const m = Number(value.slice(5, 7));
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const end = `${value}-${String(last).padStart(2, '0')}`;
    setFrom(`${value}-01`); setTo(end > today ? today : end);
  }
  function reload() { void refresh(); setPeriod(p => p); if (range) { setListBusy(true); loadSessionRows(kind, range, 0).then(r => { setRows(r.rows); setPackages(r.packages ?? null); setTotal(r.total); setListError(false); }).catch(() => setListError(true)).finally(() => setListBusy(false)); } }

  const media = kind === 'audio' || kind === 'video' || kind === 'friendly' ? data?.[kind] : null;
  const isBonus = kind === 'bonus';
  return (
    <>
      <PageHeader title={STAT_TITLES[kind]} description="Totals load when you open or refresh this page" />
      <div className="flex items-center justify-between">
        <BackLink fallback="/" className="text-sm font-semibold text-primary-ink">← Dashboard</BackLink>
      </div>
      <Card>
        <div role="group" aria-label="Period" className="mb-4 flex flex-wrap gap-2">
          {PERIODS.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={period === value} onClick={() => setPeriod(value)}
              className={`rounded-xl border px-4 py-2 text-sm font-semibold ${period === value ? 'border-primary bg-primary/10 text-primary-ink' : 'border-line text-ink-soft'}`}>{label}</button>
          ))}
        </div>
        {period === 'custom' && (
          <div className="mb-4 space-y-3">
            <p className="text-sm font-semibold">Select dates</p>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-ink-soft">From<Input type="date" max={today} value={from} onChange={e => setFrom(e.target.value)} /></label>
              <label className="text-xs text-ink-soft">To<Input type="date" max={today} value={to} onChange={e => setTo(e.target.value)} /></label>
            </div>
            <label className="block text-xs text-ink-soft">Or pick a month<Input type="month" max={today.slice(0, 7)} value={from.slice(0, 7) === to.slice(0, 7) ? from.slice(0, 7) : ''} onChange={e => pickMonth(e.target.value)} /></label>
            {!range && <p role="alert" className="text-sm text-danger-ink">Choose a start date that is not after the end date.</p>}
          </div>
        )}
        {range && <p className="mb-3 text-xs text-ink-soft">{range.from ? (range.from === range.to ? fmtDate(range.from) : `${fmtDate(range.from)} – ${fmtDate(range.to!)}`) : 'All time'} · Dhaka time</p>}
        {error && !data ? <p role="alert" className="text-danger-ink">Could not load totals. Try Refresh.</p> : loading && !data ? <p role="status">Loading…</p> : data && (
          isBonus ? (
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Total bonus & task" value={taka(data.bonus.paisa)} />
              <Stat label="Rewards paid" value={data.bonus.count} />
              <Stat label="Refer bonus" value={taka(data.bonus.refer_paisa)} />
              <Stat label="Task reward" value={taka(data.bonus.task_paisa)} />
            </div>
          ) : kind === 'free' ? (
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Free minutes" value={minutesLabel(data.free.seconds)} />
              <Stat label="Sessions" value={data.free.sessions} />
              <Stat label="Guests" value={data.free.guests} />
              <Stat label="Listener earned" value={taka(data.free.listener_paisa)} />
              <div className="col-span-2"><Stat label="Platform earned" value={taka(data.free.platform_paisa)} hint="Negative means the platform paid the Listener for free time." /></div>
            </div>
          ) : media && (
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Total minutes" value={minutesLabel(media.seconds)} hint={kind === 'friendly' ? undefined : `Free ${minutes(media.free_seconds)} min included`} />
              <Stat label="Sessions" value={media.sessions} />
              <Stat label="Guest spent" value={taka(media.guest_paisa)} />
              <Stat label="Listener earned" value={taka(media.listener_paisa)} />
              <div className="col-span-2"><Stat label="Platform earned" value={taka(media.platform_paisa)} hint="Sessions only. Chat, gifts and refer bonus are not included." /></div>
            </div>
          )
        )}
        <p className="mt-3 text-xs text-ink-soft">{NOTES[kind]}</p>
        <RefreshControl loading={loading || listBusy} updatedAt={updatedAt} failed={error || listError} onRefresh={reload} />
      </Card>
      {kind === 'friendly' && range && packages && !listError && (
        <Card>
          <h3 className="mb-3 text-lg font-bold">By package</h3>
          {packages.length === 0 ? <EmptyState>No package sessions in this period.</EmptyState> : (
            <ul className="divide-y divide-line">
              {packages.map(item => (
                <li key={item.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                  <span className="font-semibold">{item.name}</span>
                  <span>{item.sessions} sessions · {minutesLabel(item.seconds)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      <Card>
        <h3 className="mb-3 text-lg font-bold">{isBonus ? 'Rewards' : 'Sessions'}{data || rows.length ? ` (${total})` : ''}</h3>
        {listError ? <p role="alert" className="text-danger-ink">Could not load the list. Try Refresh.</p>
          : !range ? <EmptyState>Select dates to see the list.</EmptyState>
          : listBusy && rows.length === 0 ? <p role="status">Loading…</p>
          : rows.length === 0 ? <EmptyState>No sessions in this period.</EmptyState> : (
            <ul className="divide-y divide-line">
              {rows.map((row, i) => (
                <li key={row.at + i} className="flex items-start justify-between gap-3 py-3 text-sm">
                  {isBonus ? (
                    <>
                      <div><p className="font-semibold">{row.guest_name ?? 'Unknown'}</p><p className="text-xs text-ink-soft">{row.type === 'task' ? 'Task reward' : 'Refer bonus'} · {dhakaTime(row.at)}</p></div>
                      <p className="font-bold tabular-nums text-primary-ink">{taka(row.paisa ?? 0)}</p>
                    </>
                  ) : (
                    <>
                      <div className="min-w-0">
                        <p className="font-semibold">{row.guest_name ?? 'Unknown'} → {row.listener_name ?? 'Unknown'}</p>
                        <p className="text-xs text-ink-soft">{dhakaTime(row.at)} · {minutes(row.seconds ?? 0)} min{row.free_seconds ? ` (free ${minutes(row.free_seconds)})` : ''}{row.booked ? ' · Booked' : ''}{kind === 'free' && row.kind ? ` · ${row.kind}` : ''}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-bold tabular-nums">{taka(row.guest_paisa ?? 0)}</p>
                        <p className="text-xs text-ink-soft">Listener {taka(row.listener_paisa ?? 0)}</p>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        {rows.length < total && !listError && (
          <div className="mt-3"><Button type="button" variant="secondary" disabled={listBusy} onClick={() => void more()}>{listBusy ? 'Loading…' : 'Show more'}</Button></div>
        )}
      </Card>
    </>
  );
}
