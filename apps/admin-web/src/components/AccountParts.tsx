'use client';

import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { PERIODS, type PeriodKey } from '../lib/account';
import { dhakaToday } from '../lib/finance';
import { cx } from '../ui/primitives';
import { BackLink } from '../lib/nav';

/** Mobile-app frame used by every Main Account page. */
export function AppPage({ title, back, action, children }: { title: string; back?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto grid w-full max-w-md gap-3">
      <div className="flex items-center gap-2">
        {back && <BackLink fallback={back} aria-label="Back" className="grid size-9 place-items-center rounded-xl bg-surface-2 text-primary-ink"><ChevronLeft size={18} /></BackLink>}
        <h1 className="flex-1 text-lg font-bold text-ink">{title}</h1>
        {action}
      </div>
      {children}
    </div>
  );
}

export function Seg<T extends string>({ items, value, onChange }: { items: { key: T; label: string }[]; value: T; onChange: (k: T) => void }) {
  return (
    <div className="flex gap-0.5 rounded-xl bg-surface-2 p-1" role="tablist">
      {items.map((i) => (
        <button key={i.key} type="button" role="tab" aria-selected={value === i.key} onClick={() => onChange(i.key)}
          className={cx('flex-1 rounded-lg py-2 text-xs font-semibold', value === i.key ? 'bg-surface text-primary-ink shadow' : 'text-ink-soft')}>{i.label}</button>
      ))}
    </div>
  );
}

export function PeriodTabs({ value, onChange, custom, onCustom }: { value: PeriodKey; onChange: (k: PeriodKey) => void; custom: { from: string; to: string }; onCustom: (r: { from: string; to: string }) => void }) {
  const today = dhakaToday();
  const bad = value === 'custom' && (!custom.from || !custom.to || custom.from > custom.to || custom.to > today);
  return (
    <div className="grid gap-2">
      <Seg items={PERIODS} value={value} onChange={onChange} />
      {value === 'custom' && (
        <div className="grid grid-cols-2 gap-2">
          <input type="date" aria-label="From" max={today} value={custom.from} onChange={(e) => onCustom({ ...custom, from: e.target.value })} className="rounded-xl border border-line bg-surface px-3 py-2 text-sm" />
          <input type="date" aria-label="To" max={today} value={custom.to} onChange={(e) => onCustom({ ...custom, to: e.target.value })} className="rounded-xl border border-line bg-surface px-3 py-2 text-sm" />
          {bad && <p className="col-span-2 text-xs text-danger-ink">Choose a start date before the end date, not in the future.</p>}
        </div>
      )}
    </div>
  );
}

export function Hero({ label, value, children, tone = 'teal' }: { label: string; value: string; children?: ReactNode; tone?: 'teal' | 'amber' }) {
  return (
    <div className={cx('rounded-3xl p-4 text-white', tone === 'teal' ? 'bg-gradient-to-br from-[#174859] to-[#0F766E]' : 'bg-gradient-to-br from-[#92400E] to-[#B45309]')}>
      <p className="text-xs opacity-80">{label}</p>
      <p className="my-1 text-3xl font-bold tabular-nums">{value}</p>
      {children}
    </div>
  );
}
export function MiniStat({ label, value }: { label: string; value: string }) {
  return <div className="rounded-2xl bg-white/15 px-3 py-2"><p className="text-[11px] opacity-80">{label}</p><p className="text-base font-bold tabular-nums">{value}</p></div>;
}

export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="grid gap-1">
      {title && <h2 className="px-1 text-[11px] font-bold uppercase tracking-wide text-ink-soft">{title}</h2>}
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">{children}</div>
    </section>
  );
}

export function Row({ title, sub, value, valueTone, href, trailing, onClick }: { onClick?: () => void; title: string; sub?: string; value?: string; valueTone?: 'danger' | 'ok'; href?: string; trailing?: ReactNode }) {
  const inner = (
    <>
      <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-ink">{title}</p>{sub && <p className="text-xs text-ink-soft">{sub}</p>}</div>
      {trailing}
      {value && <p className={cx('text-sm font-bold tabular-nums', valueTone === 'danger' && 'text-danger-ink', valueTone === 'ok' && 'text-mint-ink')}>{value}</p>}
      {href && <ChevronRight size={16} className="text-ink-soft" aria-hidden />}
    </>
  );
  const cls = 'flex items-center gap-3 border-t border-line px-3.5 py-3 first:border-t-0';
  if (onClick) return <button type="button" onClick={onClick} className={cls + ' w-full text-left'}>{inner}</button>;
  return href ? <Link href={href} className={cls}>{inner}</Link> : <div className={cls}>{inner}</div>;
}

export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-brand-ocean/60" onClick={onClose}>
      <div role="dialog" aria-label={title} className="w-full max-w-md rounded-t-3xl bg-surface p-4 pb-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-line" />
        <h2 className="mb-2 text-base font-bold text-ink">{title}</h2>
        <div className="grid gap-2.5">{children}</div>
      </div>
    </div>
  );
}
