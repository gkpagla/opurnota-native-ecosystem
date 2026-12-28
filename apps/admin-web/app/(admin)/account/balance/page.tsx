'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { AppPage, Group, Hero, PeriodTabs, Row } from '@/src/components/AccountParts';
import { rpc, type AdjustmentRow, type AdjustmentSummary } from '@/src/lib/account';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime, taka } from '@/src/lib/format';
import { Button, Notice, cx } from '@/src/ui/primitives';
import { usePeriodData } from '../_use';

export default function Page() {
  return <RequirePermission permission="finance.read"><Balance /></RequirePermission>;
}

const LABEL = { bkash: 'bKash', test: 'Test purpose' } as const;

function Balance() {
  const { can } = useAdminSession();
  const canTag = can('finance.export');
  const { period, setPeriod, custom, setCustom, data: sum, error } = usePeriodData<AdjustmentSummary>('admin_account_adjustments_summary');
  const [rows, setRows] = useState<AdjustmentRow[]>([]);
  const [more, setMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async (before: number | null, reset: boolean) => {
    setLoading(true);
    const r = await rpc<AdjustmentRow[]>('admin_account_adjustments', { p_limit: 30, p_before: before });
    setLoading(false);
    if (!r.ok) return setMsg({ ok: false, text: r.message });
    setRows((old) => (reset ? r.data : [...old, ...r.data]));
    setMore(r.data.length === 30);
  }, []);
  useEffect(() => { void load(null, true); }, [load]);

  async function tag(row: AdjustmentRow, next: 'bkash' | 'test' | null) {
    const r = await rpc('admin_account_adjustment_tag', { p_id: row.id, p_tag: next });
    if (!r.ok) return setMsg({ ok: false, text: r.message });
    setRows((old) => old.map((x) => (x.id === row.id ? { ...x, tag: next } : x)));
    setMsg({ ok: true, text: next ? `Marked ${LABEL[next]}.` : 'Tag removed.' });
  }
  const v = (n: number | undefined) => (sum && n !== undefined ? taka(n) : '…');
  return (
    <AppPage title="Admin balance" back="/account">
      <PeriodTabs value={period} onChange={setPeriod} custom={custom} onCustom={setCustom} />
      {error && <Notice tone="danger">{error}</Notice>}
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'}>{msg.text}</Notice>}
      <Hero label="Balance added by an admin (this period)" value={v(sum?.total)}>
        <p className="text-xs opacity-80">{sum ? `${sum.count} entries` : ''} · Test purpose spending is counted as an expense in Profit &amp; Loss.</p>
      </Hero>
      <Group>
        <Row title="bKash" sub={sum ? `${sum.bkash_count} entries · real Guest deposits` : undefined} value={v(sum?.bkash)} />
        <Row title="Test purpose" sub={sum ? `${sum.test_count} entries` : undefined} value={v(sum?.test)} />
        <Row title="Not sorted yet" sub={sum ? `${sum.untagged_count} entries · never guessed` : undefined} value={v(sum?.untagged)} valueTone={sum && sum.untagged > 0 ? 'danger' : undefined} />
      </Group>
      <Group title="All entries (newest first)">
        {rows.length === 0 && !loading ? <p className="px-3.5 py-3 text-sm text-ink-soft">No entries.</p> : rows.map((r) => (
          <div key={r.id} className="grid gap-2 border-t border-line px-3.5 py-3 first:border-t-0">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-ink">{r.nickname ?? 'User'}</p><p className="text-xs text-ink-soft">{dhakaTime(r.created_at)}</p><p className="truncate text-xs text-ink-soft">{r.note}</p></div>
              <p className="text-sm font-bold tabular-nums">{taka(r.paisa)}</p>
            </div>
            <div className="flex gap-1.5" role="group" aria-label="Tag">
              {(['bkash', 'test'] as const).map((t) => (
                <button key={t} type="button" disabled={!canTag} onClick={() => void tag(r, r.tag === t ? null : t)}
                  className={cx('rounded-full border px-3 py-1 text-xs font-semibold disabled:opacity-60', r.tag === t ? 'border-primary bg-primary text-on-primary' : 'border-line text-ink')}>{LABEL[t]}</button>
              ))}
              {!r.tag && <span className="self-center text-xs text-danger-ink">Not sorted yet</span>}
            </div>
          </div>
        ))}
      </Group>
      {more && <Button variant="secondary" disabled={loading} onClick={() => void load(rows[rows.length - 1]?.id ?? null, false)}>{loading ? 'Loading…' : 'Load more'}</Button>}
      <p className="px-1 text-xs text-ink-soft">Only a tag is saved here. No wallet, ledger, billing or payout is changed. Balance added from the Admin APK arrives as “Not sorted yet”.</p>
    </AppPage>
  );
}
