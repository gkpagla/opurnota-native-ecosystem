'use client';

import { useState } from 'react';
import { taka } from '@/src/lib/format';
import { hourName, hourTick, useBusyHours, type BusyType } from '@/src/lib/busy-hours';
import { RefreshControl } from '@/src/components/RefreshControl';
import { todayDhaka, type Period } from '@/src/lib/session-stats';

const PERIODS: Array<[Period, string]> = [['today', 'Today'], ['monthly', 'Monthly'], ['custom', 'Custom'], ['all', 'All']];
const TYPES: Array<[BusyType, string]> = [['all', 'All types'], ['audio', 'Audio'], ['video', 'Video'], ['friendly', 'Friendly']];
const chip = (on: boolean) => `rounded-xl border px-3 py-1.5 text-xs font-semibold ${on ? 'border-primary bg-primary/10 text-primary-ink' : 'border-line text-ink-soft'}`;
const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString('en-US');

export function BusyHoursBox() {
  const today = todayDhaka();
  const [period, setPeriod] = useState<Period>('today');
  const [type, setType] = useState<BusyType>('all');
  const [from, setFrom] = useState(today.slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const [picked, setPicked] = useState<number | null>(null);
  const { data, error, loading, refresh, updatedAt } = useBusyHours(period, from, to, type);
  const avg = period !== 'today';
  const days = avg && data ? Math.max(1, data.days) : 1;
  const mins = (s: number) => s / 60 / days;
  const hours = data?.hours ?? [];
  const max = Math.max(0, ...hours.map(h => h.seconds));
  const best = max > 0 ? hours.find(h => h.seconds === max) : undefined;
  const sel = picked !== null ? hours.find(h => h.h === picked) : undefined;
  const unit = avg ? 'avg min / day' : 'min';
  return (
    <div className="mt-4 rounded-2xl border border-line bg-surface-2 p-3">
      <h3 className="text-base font-bold">Busy hours</h3>
      {error && !data ? <p role="alert" className="mt-2 text-sm text-danger-ink">Busy hours are not available yet.</p> : !data && loading ? <p role="status" className="mt-2 text-sm">Loading…</p> : data && (
        <>
          <p className="mt-1 text-sm font-bold text-[#F97316]">{best ? `Busiest: ${hourName(best.h)} · ${fmt(mins(best.seconds))} ${unit}` : 'No sessions in this period'}</p>
          {sel && (
            <p className="mt-2 rounded-xl border border-primary bg-surface px-3 py-2 text-xs">
              {hourName(sel.h)} · <b>{fmt(mins(sel.seconds))} {unit}</b> · {fmt(sel.sessions / days)} {avg ? 'sessions / day' : 'sessions'} · {taka(Math.round(sel.guest_paisa / days))}{avg ? ' / day' : ''}
            </p>
          )}
          {max === 0 ? <p className="mt-3 rounded-xl border border-dashed border-line px-3 py-6 text-center text-sm text-ink-soft">No session minutes to show.</p> : (
            <>
              <div role="img" aria-label="Session minutes by hour, Dhaka time" className="mt-3 flex h-32 items-end gap-0.5 border-b border-line">
                {hours.map(h => (
                  <button key={h.h} type="button" aria-label={`${hourName(h.h)}: ${fmt(mins(h.seconds))} ${unit}`} onClick={() => setPicked(p => (p === h.h ? null : h.h))}
                    className="flex h-full min-w-0 flex-1 items-end">
                    <span className={`block w-full rounded-t ${best && h.h === best.h ? 'bg-[#F97316]' : 'bg-[#2DD4BF]'} ${picked === h.h ? 'outline outline-2 outline-white' : ''}`}
                      style={{ height: `${Math.max(h.seconds > 0 ? 3 : 0, (h.seconds / max) * 100)}%` }} />
                  </button>
                ))}
              </div>
              <div className="mt-1 flex gap-0.5">
                {hours.map(h => <span key={h.h} className="min-w-0 flex-1 whitespace-nowrap text-center text-[10px] text-ink-soft">{h.h % 3 === 0 ? hourTick(h.h) : ''}</span>)}
              </div>
            </>
          )}
          {avg && <p className="mt-1 text-xs text-ink-soft">Average minutes per day: total ÷ {data.days} days ({data.from} to {data.to}).</p>}
        </>
      )}
      <div role="group" aria-label="Period" className="mt-3 flex flex-wrap gap-2">
        {PERIODS.map(([v, l]) => <button key={v} type="button" aria-pressed={period === v} onClick={() => { setPeriod(v); setPicked(null); }} className={chip(period === v)}>{l}</button>)}
      </div>
      {period === 'custom' && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="text-xs text-ink-soft">From<input type="date" max={today} value={from} onChange={e => setFrom(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink" /></label>
          <label className="text-xs text-ink-soft">To<input type="date" max={today} value={to} onChange={e => setTo(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink" /></label>
          {from > to && <p role="alert" className="col-span-2 text-xs text-danger-ink">Choose a start date that is not after the end date.</p>}
        </div>
      )}
      <div role="group" aria-label="Session type" className="mt-2 flex flex-wrap gap-2">
        {TYPES.map(([v, l]) => <button key={v} type="button" aria-pressed={type === v} onClick={() => { setType(v); setPicked(null); }} className={chip(type === v)}>{l}</button>)}
      </div>
      <p className="mt-2 text-xs text-ink-soft">Dhaka time{period === 'today' ? ' · updates every 5 min while this page is open' : ''}</p>
      <RefreshControl loading={loading} updatedAt={updatedAt} failed={error} onRefresh={() => void refresh()} />
    </div>
  );
}
