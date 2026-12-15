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
      setMessage({ tone: 'danger', text: "রেট লোড করা যায়নি." });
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
      setMessage({ tone: 'danger', text: "অতিথির রেট শ্রোতার রেটের সমান বা বেশি হতে হবে." });
      return;
    }
    if (side === 'listener' && (value === null || value <= 0 || value > rate.customer_paisa)) {
      setMessage({ tone: 'danger', text: "শ্রোতার রেট শূন্যের বেশি এবং অতিথির রেটের সমান বা কম হতে হবে." });
      return;
    }
    const from = side === 'customer' ? rate.customer_paisa : rate.listener_paisa;
    if (value === from) {
      setMessage({ tone: 'warn', text: "কোনো পরিবর্তন নেই." });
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
      setError(/Permission/.test(saveError.message) ? 'রেট পরিবর্তনের অনুমতি আপনার নেই।' : 'রেট সংরক্ষণ হয়নি। আবার লোড করে চেষ্টা করুন।');
      return;
    }
    setPending(null);
    setMessage({ tone: 'ok', text: "নতুন রেট পরের কল থেকে কার্যকর হবে. নিরীক্ষা লগে লেখা হয়েছে." });
    await load();
  }

  const manage = can('rates.manage');

  return (
    <>
      <div className="mb-5 rounded-2xl border border-line bg-gradient-to-br from-primary/10 via-surface to-surface p-4 sm:p-6">
        <PageHeader
        title="কলের রেট"
        description="প্রতি মিনিটের রেট টাকায় দেখানো হয়। admin_set_rate_checked দিয়ে অনুমতি ও কারণ যাচাই করে সংরক্ষণ করা হয়। নতুন রেট পরের কল থেকে কার্যকর হয়।"
      />
      </div>
      <div className="grid gap-4">
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        {!manage && <Notice>আপনার শুধু দেখার অনুমতি আছে.</Notice>}
        <div className="grid gap-4 md:grid-cols-2">
          {(rates ?? []).map((rate) => {
            const margin = rate.customer_paisa - rate.listener_paisa;
            const marginPercent = rate.customer_paisa > 0 ? Math.round((margin / rate.customer_paisa) * 1000) / 10 : 0;
            return (
              <Card key={rate.media} className="grid gap-4">
                <div className="flex items-baseline justify-between">
                  <h2 className="text-lg font-bold">{rate.media === 'audio' ? "অডিও কল" : "ভিডিও কল"}</h2>
                  <span className="text-xs text-ink-soft">Platform মুনাফার ব্যবধান {taka(margin)} / মিনিট ({marginPercent}%)</span>
                </div>
                {(['customer', 'listener'] as const).map((side) => (
                  <form key={side} onSubmit={(e) => propose(e, rate, side)} className="flex items-end gap-2">
                    <div className="flex-1">
                      <Field label={side === 'customer' ? "অতিথি পায় (৳ / মিনিট)" : "শ্রোতা আয় (৳ / মিনিট)"}>
                        <Input
                          inputMode="decimal"
                          disabled={!manage}
                          value={drafts[`${rate.media}:${side}`] ?? ''}
                          onChange={(e) => setDrafts((d) => ({ ...d, [`${rate.media}:${side}`]: e.target.value }))}
                        />
                      </Field>
                    </div>
                    {manage && <Button type="submit" variant="secondary">পরিবর্তন</Button>}
                  </form>
                ))}
              </Card>
            );
          })}
        </div>
        <Notice tone="primary" title="20% মুনাফা guard">
          এখন শুধু মুনাফার ব্যবধান % দেখানো হচ্ছে. লাইভ রেটে 20% guard boshano হবে কি না জিকের decision বাকি (নিরীক্ষা doc, point 3), তাই কোনো ব্লক নেই.
        </Notice>
      </div>
      <ReasonDialog
        open={pending !== null}
        title="রেট পরিবর্তন নিশ্চিত করুন"
        summary={pending && (
          <p>
            {pending.media === 'audio' ? "অডিও" : "ভিডিও"} · {pending.side === 'customer' ? "অতিথি পায়" : "শ্রোতা আয়"}:{' '}
            <strong>{taka(pending.from)}</strong> → <strong>{taka(pending.to)}</strong> / মিনিট
          </p>
        )}
        confirmLabel="রেট সংরক্ষণ করুন"
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}
