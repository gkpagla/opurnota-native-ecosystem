'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { AppPage, Group, Hero, PeriodTabs, Row, Seg } from '@/src/components/AccountParts';
import { rpc, type AdjustmentRow, type AdjustmentSummary } from '@/src/lib/account';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime, taka } from '@/src/lib/format';
import { addDays } from '@/src/lib/finance';
import { Button, Notice, cx } from '@/src/ui/primitives';
import { usePeriodData } from '../_use';
import { useKeptState } from '@/src/lib/nav';

const sessionWords = (s: string | null) => (s ?? '').replace(/কল চার্জ/g, 'সেশন চার্জ').replace(/কল থেকে আয়/g, 'সেশন থেকে আয়').replace(/ভিডিও কল চ্যাট মেসেজ/g, 'ভিডিও সেশন চ্যাট মেসেজ');


export default function Page() {
  return <RequirePermission permission="finance.read"><Balance /></RequirePermission>;
}

type Tag = 'bkash' | 'test' | 'bonus' | null;
type Tab = 'untagged' | 'bkash' | 'bonus' | 'test';
const LABEL = { bkash: 'bKash', bonus: 'Bonus', test: 'Test purpose' } as const;
const PAGE = 100;
const WANT = 30;

function Balance() {
  const { can } = useAdminSession();
  const canTag = can('finance.export');
  const { period, setPeriod, custom, setCustom, range, data: sum, error, reload } = usePeriodData<AdjustmentSummary>('admin_account_adjustments_summary');
  const [tab, setTab] = useKeptState<Tab>('tab', 'untagged');
  const [rows, setRows] = useState<AdjustmentRow[]>([]);
  const [more, setMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; undo?: { id: number; prev: Tag } } | null>(null);

  const start = new Date(`${range.from}T00:00:00+06:00`).getTime();
  const end = new Date(`${addDays(range.to, 1)}T00:00:00+06:00`).getTime();
  const inRange = (r: AdjustmentRow) => { const t = new Date(r.created_at).getTime(); return t >= start && t < end; };
  const tagOf = (r: AdjustmentRow): Tab => r.tag ?? 'untagged';
  const visible = rows.filter((r) => inRange(r) && tagOf(r) === tab);
  const last = rows.at(-1);
  const oldest = last ? new Date(last.created_at).getTime() : Infinity;

  const loadPage = useCallback(async (before: number | null) => {
    setLoading(true);
    const r = await rpc<AdjustmentRow[]>('admin_account_adjustments', { p_limit: PAGE, p_before: before });
    setLoading(false);
    if (!r.ok) { setMore(false); return setMsg({ ok: false, text: r.message }); }
    setRows((old) => (before === null ? r.data : [...old, ...r.data]));
    setMore(r.data.length === PAGE);
  }, []);
  useEffect(() => { void loadPage(null); }, [loadPage]);
  // Keep loading older pages until this tab has enough rows for the chosen period, or the list has gone past the period.
  useEffect(() => {
    if (loading || !more || !last) return;
    if (visible.length < WANT && oldest >= start) void loadPage(last.id);
  }, [loading, more, last, visible.length, oldest, start, loadPage]);

  async function tag(row: AdjustmentRow, next: Tag, isUndo = false) {
    const prev = row.tag;
    const r = await rpc('admin_account_adjustment_tag', { p_id: row.id, p_tag: next });
    if (!r.ok) return setMsg({ ok: false, text: r.message });
    setRows((old) => old.map((x) => (x.id === row.id ? { ...x, tag: next } : x)));
    reload();
    setMsg(isUndo ? { ok: true, text: 'Undone.' } : { ok: true, text: next ? `Moved to ${LABEL[next]}` : 'Moved to Not sorted yet', undo: { id: row.id, prev } });
  }
  const undo = () => { const u = msg?.undo; const row = rows.find((x) => x.id === u?.id); if (u && row) void tag(row, u.prev, true); };

  const count = (t: Tab) => (sum ? (t === 'untagged' ? sum.untagged_count : t === 'bkash' ? sum.bkash_count : t === 'bonus' ? sum.bonus_count : sum.test_count) : undefined);
  const v = (n: number | undefined) => (sum && n !== undefined ? taka(n) : '…');
  const tabs: { key: Tab; label: string }[] = [
    { key: 'untagged', label: `Not sorted yet${count('untagged') !== undefined ? ` (${count('untagged')})` : ''}` },
    { key: 'bkash', label: `bKash${count('bkash') !== undefined ? ` (${count('bkash')})` : ''}` },
    { key: 'bonus', label: `Bonus${count('bonus') !== undefined ? ` (${count('bonus')})` : ''}` },
    { key: 'test', label: `Test purpose${count('test') !== undefined ? ` (${count('test')})` : ''}` },
  ];
  const allDone = tab === 'untagged' && sum !== null && sum.untagged_count === 0;
  return (
    <AppPage title="Admin balance" back="/account">
      <PeriodTabs value={period} onChange={(k) => { setPeriod(k); setMsg(null); }} custom={custom} onCustom={setCustom} />
      {error && <Notice tone="danger">{error}</Notice>}
      <Hero label="Balance added by an admin (this period)" value={v(sum?.total)}>
        <p className="text-xs opacity-80">{sum ? `${sum.count} entries` : ''} · Bonus and test money count as an expense when spent (Profit &amp; Loss).</p>
      </Hero>
      <Group>
        <Row title="bKash" sub="Real Guest deposits" value={v(sum?.bkash)} />
        <Row title="Bonus" sub="Direct bonus" value={v(sum?.bonus)} />
        <Row title="Test purpose" value={v(sum?.test)} />
        <Row title="Not sorted yet" sub="Never guessed from the note" value={v(sum?.untagged)} valueTone={sum && sum.untagged > 0 ? 'danger' : undefined} />
      </Group>
      <Seg items={tabs} value={tab} onChange={(k) => { setTab(k); setMsg(null); }} />
      {msg && (
        <Notice tone={msg.ok ? 'ok' : 'danger'}>
          {msg.text}
          {msg.undo && <button type="button" onClick={undo} className="ml-2 font-bold underline">Undo</button>}
        </Notice>
      )}
      {allDone ? <Notice tone="ok">All sorted. Nothing is waiting in this period.</Notice> : (
        <Group title={`${tab === 'untagged' ? 'Not sorted yet' : LABEL[tab]} · newest first`}>
          {visible.length === 0 && !loading && <p className="px-3.5 py-3 text-sm text-ink-soft">No entries here for this period.</p>}
          {visible.map((r) => (
            <div key={r.id} className="grid gap-2 border-t border-line px-3.5 py-3 first:border-t-0">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-ink">{r.nickname ?? 'User'}</p><p className="text-xs text-ink-soft">{dhakaTime(r.created_at)}</p><p className="truncate text-xs text-ink-soft">{sessionWords(r.note)}</p></div>
                <p className="text-sm font-bold tabular-nums">{taka(r.paisa)}</p>
              </div>
              <div className="flex gap-1.5" role="group" aria-label="Tag">
                {(['bkash', 'bonus', 'test'] as const).map((t) => (
                  <button key={t} type="button" disabled={!canTag} onClick={() => { if (r.tag !== t) void tag(r, t); }}
                    className={cx('rounded-full border px-3 py-1 text-xs font-semibold disabled:opacity-60', r.tag === t ? 'border-primary bg-primary text-on-primary' : 'border-line text-ink')}>{LABEL[t]}</button>
                ))}
              </div>
            </div>
          ))}
          {loading && <p className="px-3.5 py-3 text-sm text-ink-soft">Loading…</p>}
        </Group>
      )}
      {more && !loading && visible.length > 0 && <Button variant="secondary" onClick={() => void loadPage(last?.id ?? null)}>Load older entries</Button>}
      <p className="px-1 text-xs text-ink-soft">Only a tag is saved here. No wallet, ledger, billing or payout is changed. Balance added from the Admin APK arrives as “Not sorted yet”.</p>
    </AppPage>
  );
}
