'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { getSupabase } from '@/src/lib/supabase';
import { dhakaTime, taka } from '@/src/lib/format';
import { Button, Card } from '@/src/ui/primitives';

export type MoneyCard = 'balance' | 'earned' | 'sms' | 'pending' | 'paid';
export const MONEY_TITLES: Record<MoneyCard, string> = { balance: 'ব্যালেন্স', earned: 'মোট আয়', sms: 'এসএমএস খরচ', pending: 'উত্তোলন বাকি', paid: 'মোট উত্তোলন' };
interface Summary { balance: number; earned: number; sms_cost: number; pending: number; paid: number }

/** Compact Listener card: one request on open, each tile opens its own history. */
export function ListenerMoneySummary({ userId, nickname, phone, active, verified, joined, onOpen }: {
  userId: string; nickname: string; phone: string | null; active: string; verified: boolean; joined: string; onOpen: (c: MoneyCard) => void;
}) {
  const [s, setS] = useState<Summary | null | undefined>(undefined);
  useEffect(() => {
    void getSupabase().rpc('listener_money_summary', { p_user: userId }).then(({ data, error }) => setS(error ? null : (data as Summary)));
  }, [userId]);
  const tile = (c: MoneyCard, v: number | undefined, cls: string, icon = '') => (
    <button key={c} type="button" onClick={() => onOpen(c)} className={`rounded-xl px-3 py-2 text-left ${cls}`}>
      <span className="block text-[11px] text-ink-soft">{icon}{MONEY_TITLES[c]}</span>
      <span className="block text-sm font-bold tabular-nums">{v === undefined ? '—' : taka(v)}</span>
    </button>
  );
  return (
    <Card>
      <div className="flex items-center gap-3">
        <div className="grid h-11 w-11 place-items-center rounded-full bg-primary text-lg font-bold text-white">{nickname.charAt(0).toUpperCase() || '?'}</div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold">{nickname}</p>
          <p className="text-xs text-ink-soft">শ্রোতা{phone ? ` • ${phone}` : ''}</p>
        </div>
        <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-semibold">{active}</span>
      </div>
      <button type="button" onClick={() => onOpen('balance')} className="mt-3 block text-left">
        <span className="block text-xs text-ink-soft">ব্যালেন্স</span>
        <span className="block text-3xl font-extrabold tabular-nums">{s ? taka(s.balance) : s === null ? '—' : '…'}</span>
      </button>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        {tile('earned', s?.earned, 'bg-surface-2')}
        {tile('sms', s?.sms_cost, 'bg-red-50 text-red-700')}
        {tile('pending', s?.pending, 'bg-amber-50 text-amber-700', '⏳ ')}
        {tile('paid', s?.paid, 'bg-green-50 text-green-700', '✓ ')}
      </div>
      {s === null && <p className="mt-2 text-xs text-ink-soft">হিসাব আনা যায়নি।</p>}
      <p className="mt-2 text-[11px] text-ink-soft">যাচাই: {verified ? 'হ্যাঁ' : 'না'} • যোগদান: {dhakaTime(joined).split(',')[0]}</p>
    </Card>
  );
}

interface Row { at: string; paisa: number; label: string }


/** Stored ledger notes keep the old word "কল"; show "সেশন" on screen only (stored rows and server matching stay as they are). */
const sessionWords = (s: string) => s.replace(/কল চার্জ/g, 'সেশন চার্জ').replace(/কল থেকে আয়/g, 'সেশন থেকে আয়').replace(/ভিডিও কল চ্যাট মেসেজ/g, 'ভিডিও সেশন চ্যাট মেসেজ');

export function ListenerMoneyHistory({ userId, card, onBack }: { userId: string; card: MoneyCard; onBack: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(true);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async (before: string | null) => {
    setBusy(true); setFailed(false);
    const { data, error } = await getSupabase().rpc('listener_money_history', { p_card: card, p_user: userId, p_before: before, p_limit: 30 });
    setBusy(false);
    if (error) { setFailed(true); return; }
    const got = (data ?? []) as Row[];
    setRows((r) => (before ? [...r, ...got] : got)); setMore(got.length === 30);
  }, [card, userId]);
  useEffect(() => { void load(null); }, [load]);
  return (
    <>
      <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-primary-ink"><ChevronLeft size={16} /> ফিরে যান</button>
      <Card>
        <h2 className="text-base font-bold">{MONEY_TITLES[card]} · ইতিহাস</h2>
        <ul className="mt-2 divide-y divide-line">
          {rows.map((r, i) => (
            <li key={i} className="flex items-center gap-3 py-2 text-sm">
              <div className="min-w-0 flex-1"><p className="truncate font-semibold">{sessionWords(r.label) || MONEY_TITLES[card]}</p><p className="text-[11px] text-ink-soft">{dhakaTime(r.at)}</p></div>
              <span className={`font-bold tabular-nums ${card === 'pending' ? 'text-amber-700' : card === 'paid' ? 'text-green-700' : r.paisa < 0 ? 'text-red-700' : 'text-green-700'}`}>{card === 'pending' || card === 'paid' ? '' : r.paisa < 0 ? '−' : '+'}{taka(Math.abs(r.paisa))}</span>
            </li>
          ))}
        </ul>
        {busy && <p className="py-2 text-sm text-ink-soft">লোড হচ্ছে…</p>}
        {!busy && !failed && rows.length === 0 && <p className="py-2 text-sm text-ink-soft">এখনো কিছু নেই।</p>}
        {failed && <p className="py-2 text-sm text-ink-soft">ইতিহাস আনা যায়নি।</p>}
        {!busy && more && <Button variant="secondary" onClick={() => void load(rows[rows.length - 1]?.at ?? null)}>আরও দেখুন</Button>}
      </Card>
    </>
  );
}
