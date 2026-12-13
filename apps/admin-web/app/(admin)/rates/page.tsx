'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import { recordClientAudit } from '@/src/lib/audit';
import { paisaToInput, parseTaka, taka } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { Button, Card, Field, Input, Notice, PageHeader } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

interface RateRow {
  media: 'audio' | 'video';
  customer_paisa: number;
  listener_paisa: number;
}

interface PendingChange {
  media: RateRow['media'];
  side: 'customer' | 'listener';
  from: number;
  to: number;
}

const MAX_PAISA = 100_000_000;

export default function RatesPage() {
  return (
    <RequirePermission permission="rates.read">
      <Rates />
    </RequirePermission>
  );
}

function Rates() {
  const { can } = useAdminSession();
  const [rates, setRates] = useState<RateRow[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<PendingChange | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data, error: loadError } = await getSupabase()
      .from('cash_rates')
      .select('media,customer_paisa,listener_paisa')
      .order('media');
    if (loadError) {
      setMessage({ tone: 'danger', text: 'Rate load kora jayni.' });
      return;
    }
    const rows = (data as RateRow[] | null) ?? [];
    setRates(rows);
    setDrafts(Object.fromEntries(rows.flatMap((r) => [
      [`${r.media}:customer`, paisaToInput(r.customer_paisa)],
      [`${r.media}:listener`, paisaToInput(r.listener_paisa)],
    ])));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Same validation as the live admin (admin-cash.tsx); the live RPC enforces it again.
  function propose(event: FormEvent, rate: RateRow, side: PendingChange['side']) {
    event.preventDefault();
    setMessage(null);
    const value = parseTaka(drafts[`${rate.media}:${side}`] ?? '');
    if (side === 'customer' && (value === null || value < rate.listener_paisa || value > MAX_PAISA)) {
      setMessage({ tone: 'danger', text: 'Guest rate listener rate-er shoman ba beshi hote hobe.' });
      return;
    }
    if (side === 'listener' && (value === null || value <= 0 || value > rate.customer_paisa)) {
      setMessage({ tone: 'danger', text: 'Listener rate 0-er beshi ar guest rate-er shoman ba kom hote hobe.' });
      return;
    }
    const from = side === 'customer' ? rate.customer_paisa : rate.listener_paisa;
    if (value === from) {
      setMessage({ tone: 'warn', text: 'Kono change nei.' });
      return;
    }
    setPending({ media: rate.media, side, from, to: value as number });
  }

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true);
    setError('');
    const fn = pending.side === 'customer' ? 'admin_set_cash_rate' : 'admin_set_listener_rate';
    const { error: saveError } = await getSupabase().rpc(fn, { p_media: pending.media, p_paisa: pending.to });
    if (saveError) {
      setBusy(false);
      setError('Rate save hoyni. Refresh kore abar try korun.');
      return;
    }
    const audited = await recordClientAudit({
      action: pending.side === 'customer' ? 'rate.customer_set' : 'rate.listener_set',
      targetType: 'cash_rate',
      targetId: pending.media,
      reason,
      before: { paisa: pending.from },
      after: { paisa: pending.to },
    });
    setBusy(false);
    setPending(null);
    setMessage(audited
      ? { tone: 'ok', text: 'Notun rate porer call theke cholbe. Audit log-e lekha hoyeche.' }
      : { tone: 'warn', text: 'Rate save hoyeche, kintu audit entry lekha jayni.' });
    await load();
  }

  const manage = can('rates.manage');

  return (
    <>
      <PageHeader
        title="Call rates"
        description="Per-minute rate, taka-y. Live RPC (admin_set_cash_rate, admin_set_listener_rate) diye save hoy. Notun rate porer call theke."
      />
      <div className="grid gap-4">
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        {!manage && <Notice>Apnar shudhu dekhar permission ache.</Notice>}
        <div className="grid gap-4 md:grid-cols-2">
          {(rates ?? []).map((rate) => {
            const margin = rate.customer_paisa - rate.listener_paisa;
            const marginPercent = rate.customer_paisa > 0 ? Math.round((margin / rate.customer_paisa) * 1000) / 10 : 0;
            return (
              <Card key={rate.media} className="grid gap-4">
                <div className="flex items-baseline justify-between">
                  <h2 className="text-lg font-bold">{rate.media === 'audio' ? 'Audio call' : 'Video call'}</h2>
                  <span className="text-xs text-ink-soft">Platform margin {taka(margin)} / min ({marginPercent}%)</span>
                </div>
                {(['customer', 'listener'] as const).map((side) => (
                  <form key={side} onSubmit={(e) => propose(e, rate, side)} className="flex items-end gap-2">
                    <div className="flex-1">
                      <Field label={side === 'customer' ? 'Guest pay (৳ / min)' : 'Listener earning (৳ / min)'}>
                        <Input
                          inputMode="decimal"
                          disabled={!manage}
                          value={drafts[`${rate.media}:${side}`] ?? ''}
                          onChange={(e) => setDrafts((d) => ({ ...d, [`${rate.media}:${side}`]: e.target.value }))}
                        />
                      </Field>
                    </div>
                    {manage && <Button type="submit" variant="secondary">Change</Button>}
                  </form>
                ))}
              </Card>
            );
          })}
        </div>
        <Notice tone="primary" title="20% profit guard">
          Ekhon shudhu margin % dekhano hocche. Live rate-e 20% guard boshano hobe kina GK-er decision baki (audit doc, point 3), tai kono block nei.
        </Notice>
      </div>
      <ReasonDialog
        open={pending !== null}
        title="Rate change confirm korun"
        summary={pending && (
          <p>
            {pending.media === 'audio' ? 'Audio' : 'Video'} · {pending.side === 'customer' ? 'Guest pay' : 'Listener earning'}:{' '}
            <strong>{taka(pending.from)}</strong> → <strong>{taka(pending.to)}</strong> / min
          </p>
        )}
        confirmLabel="Rate save korun"
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}
