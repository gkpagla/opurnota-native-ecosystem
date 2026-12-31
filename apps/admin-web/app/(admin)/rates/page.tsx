'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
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
      setMessage({ tone: 'danger', text: "Could not load rates." });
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
      setMessage({ tone: 'danger', text: "The Guest rate must be equal to or higher than the Listener rate." });
      return;
    }
    if (side === 'listener' && (value === null || value <= 0 || value > rate.customer_paisa)) {
      setMessage({ tone: 'danger', text: "Listener rate must be above zero and equal to or less than the Guest rate." });
      return;
    }
    const from = side === 'customer' ? rate.customer_paisa : rate.listener_paisa;
    if (value === from) {
      setMessage({ tone: 'warn', text: "No changes." });
      return;
    }
    setPending({ media: rate.media, side, from, to: value as number });
  }

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true);
    setError('');
    // Checked RPC: rates.manage + reason + the unchanged live rate RPC + audit entry, one transaction.
    const { error: saveError } = await getSupabase().rpc('admin_set_rate_checked', {
      p_side: pending.side, p_media: pending.media, p_paisa: pending.to, p_reason: reason,
    });
    setBusy(false);
    if (saveError) {
      setError(/Permission/.test(saveError.message) ? 'You do not have permission to change rates.' : 'Rate not saved. Reload and try again.');
      return;
    }
    setPending(null);
    setMessage({ tone: 'ok', text: "The new rate takes effect from the next session. Written to the audit log." });
    await load();
  }

  const manage = can('rates.manage');

  return (
    <>
      <div className="mb-5 rounded-2xl border border-line bg-gradient-to-br from-primary/10 via-surface to-surface p-4 sm:p-6">
        <PageHeader
        title="Session rate"
        description="The per-minute rate is shown in taka. It is saved after checking permission and reason via admin_set_rate_checked. The new rate applies from the next session."
      />
      </div>
      <div className="grid gap-4">
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        {!manage && <Notice>You have view-only access.</Notice>}
        <div className="grid gap-4 md:grid-cols-2">
          {(rates ?? []).map((rate) => {
            const margin = rate.customer_paisa - rate.listener_paisa;
            const marginPercent = rate.customer_paisa > 0 ? Math.round((margin / rate.customer_paisa) * 1000) / 10 : 0;
            return (
              <Card key={rate.media} className="grid gap-4">
                <div className="flex items-baseline justify-between">
                  <h2 className="text-lg font-bold">{rate.media === 'audio' ? "Audio session" : "Video session"}</h2>
                  <span className="text-xs text-ink-soft">Platform profit margin {taka(margin)} / minute ({marginPercent}%)</span>
                </div>
                {(['customer', 'listener'] as const).map((side) => (
                  <form key={side} onSubmit={(e) => propose(e, rate, side)} className="flex items-end gap-2">
                    <div className="flex-1">
                      <Field label={side === 'customer' ? "Guest pays (৳ / minute)" : "Listener earns (৳ / minute)"}>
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
          Currently only the profit margin % is shown. Whether a 20% guard will be applied to live rates is pending GK’s decision (audit doc, point 3), so nothing is blocked.
        </Notice>
      </div>
      <ReasonDialog
        reasons={["সেশনের রেট হালনাগাদ", "আগের রেট সংশোধন"]}
        open={pending !== null}
        title="Confirm rate change"
        summary={pending && (
          <p>
            {pending.media === 'audio' ? "Audio" : "Video"} · {pending.side === 'customer' ? "Guest gets" : "Listener earns"}:{' '}
            <strong>{taka(pending.from)}</strong> → <strong>{taka(pending.to)}</strong> / minute
          </p>
        )}
        confirmLabel="Save rate"
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}
