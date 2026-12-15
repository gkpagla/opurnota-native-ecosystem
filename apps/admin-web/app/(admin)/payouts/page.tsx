'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime, taka } from '@/src/lib/format';
import {
  isDue,
  loadCashQueue,
  loadKycStatus,
  METHODS,
  reviewCash,
  TRX_PATTERN,
  type CashKind,
  type CashRequest,
} from '@/src/lib/operations';
import { Badge, Button, Card, cx, EmptyState, Field, Input, Notice, PageHeader, Select } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

const STATUS = {
  pending: { label: "অপেক্ষমাণ", tone: 'warn' },
  approved: { label: "অনুমোদিত", tone: 'ok' },
  paid: { label: "পরিশোধিত", tone: 'ok' },
  rejected: { label: "বাতিল", tone: 'neutral' },
} as const;

type Pending = { row: CashRequest; action: 'approved' | 'paid' | 'rejected'; method: string | null; reference: string | null };

export default function PayoutsPage() {
  return (
    <RequirePermission permission="payouts.read">
      <Payouts />
    </RequirePermission>
  );
}

function Payouts() {
  const { can } = useAdminSession();
  const canManage = can('payouts.manage');
  const [kind, setKind] = useState<CashKind>('withdrawal');
  const [offset, setOffset] = useState(0);
  const [pendingOnly, setPendingOnly] = useState(true);
  const [rows, setRows] = useState<CashRequest[] | null>(null);
  const [kyc, setKyc] = useState<Map<string, boolean> | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);

  const load = useCallback(async () => {
    setRows(null);
    const result = await loadCashQueue(kind, offset);
    setFailed(result.state !== 'ok');
    const list = result.state === 'ok' ? result.data ?? [] : [];
    setRows(list);
    setKyc(kind === 'withdrawal' ? await loadKycStatus([...new Set(list.map((r) => r.user_id))]) : null);
  }, [kind, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true);
    setError('');
    const { row, action, method, reference } = pending;
    const result = await reviewCash(row.id, action, method, reference, reason);
    setBusy(false);
    if (result.state !== 'ok') {
      setError(
        result.state === 'missing'
          ? 'নিরাপত্তার মাইগ্রেশন (20261214030000) এখনও প্রয়োগ করা হয়নি।'
          : result.message.includes('already processed')
            ? 'এই অনুরোধ আগেই প্রক্রিয়া করা হয়েছে। আবার লোড করুন।'
            : 'লেনদেন নিশ্চিত হয়নি। পরিমাণ, তারিখ ও লেনদেনের পরিচিতি যাচাই করুন।',
      );
      return;
    }
    setPending(null);
    setMessage({ tone: 'ok', text: "সংরক্ষণ হয়েছে, নিরীক্ষা লগে লেখা হয়েছে." });
    await load();
  }

  const visible = pendingOnly ? rows?.filter((r) => r.status === 'pending') : rows;
  const total = rows?.[0]?.total ?? 0;

  return (
    <>
      <PageHeader
        title="উত্তোলন &amp; deposits"
        description="লাইভ উত্তোলন ও জমার তালিকা (admin_cash_requests)। লেনদেনের পরিচিতি, উত্তোলনের দিন (১০, ২০, ৩০ তারিখ) ও পরিমাণ সার্ভারে যাচাই হয়। প্রতিটি সিদ্ধান্তের কারণ নিরীক্ষা লগে লেখা হয়।"
      />
      <div className="grid gap-4">
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        {failed && <Notice tone="danger">তালিকা লোড করা যায়নি.</Notice>}
        {!canManage && <Notice>আপনার শুধু দেখার অনুমতি আছে. Paid/approve/reject মালিক বা অর্থ বিভাগ ভূমিকার কাজ.</Notice>}

        <div className="flex flex-wrap gap-2">
          <div className="inline-flex rounded-xl border border-line bg-surface p-1">
            {(['withdrawal', 'deposit'] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => { setKind(k); setOffset(0); }}
                className={cx('rounded-lg px-4 py-2 text-sm font-semibold', kind === k ? 'bg-primary text-on-primary' : 'text-ink-soft hover:text-ink')}
              >
                {k === 'withdrawal' ? "Uttolon (উত্তোলন)" : "টাকা joma"}
              </button>
            ))}
          </div>
          <div className="inline-flex rounded-xl border border-line bg-surface p-1">
            {[true, false].map((value) => (
              <button
                key={String(value)}
                type="button"
                aria-pressed={pendingOnly === value}
                onClick={() => setPendingOnly(value)}
                className={cx('rounded-lg px-4 py-2 text-sm font-semibold', pendingOnly === value ? 'bg-surface-3 text-ink' : 'text-ink-soft hover:text-ink')}
              >
                {value ? "অপেক্ষমাণ" : "সব"}
              </button>
            ))}
          </div>
        </div>

        {kind === 'withdrawal' && (
          <Notice tone="primary">
            GK rule: পরিচয় যাচাই ছাড়া উত্তোলন হবে না. লাইভ সিস্টেম এখনও পরিচয় যাচাই check করে না. পরিচয় যাচাই বাকি থাকলে লাল badge দেখাবে আর পরিশোধিত করার আগে আলাদা নিশ্চিত করুন লাগবে. সার্ভারে করা ব্লক করা হবে জিকের অনুমোদনের পর (লাইভ উত্তোলন rule বদলানো).
            {kyc === null && ' (পরিচয় যাচাইয়ের মাইগ্রেশন এখনও প্রয়োগ করা হয়নি, তাই অবস্থা জানা যাচ্ছে না।)'}
          </Notice>
        )}

        {!visible ? (
          <p role="status" className="text-sm text-ink-soft">লোড হচ্ছে…</p>
        ) : !visible.length ? (
          <EmptyState>{pendingOnly ? "এই pata-y অপেক্ষমাণ অনুরোধ নেই." : "কোনো অনুরোধ নেই."}</EmptyState>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {visible.map((row) => (
              <CashCard
                key={row.id}
                row={row}
                kind={kind}
                kycVerified={kyc ? kyc.get(row.user_id) ?? false : null}
                canManage={canManage}
                onSubmit={(action, method, reference) => setPending({ row, action, method, reference })}
              />
            ))}
          </div>
        )}

        {(offset > 0 || total > offset + 25) && (
          <div className="flex justify-between">
            <Button variant="secondary" disabled={offset === 0} onClick={() => setOffset(offset - 25)}>আগের</Button>
            <Button variant="secondary" disabled={total <= offset + 25} onClick={() => setOffset(offset + 25)}>পরের</Button>
          </div>
        )}
      </div>

      <ReasonDialog
        open={pending !== null}
        title={
          pending?.action === 'paid' ? "উত্তোলন পরিশোধিত হিসেবে রেকর্ড করবেন?" :
          pending?.action === 'approved' ? "টাকা joma অনুমোদন করবেন?" :
          kind === 'withdrawal' ? "Uttolon বাতিল করবেন?" : "Joma অনুরোধ বাতিল করবেন?"
        }
        summary={
          pending ? (
            <>
              {pending.row.nickname} · {taka(pending.row.paisa)}
              {pending.reference && <> · TrxID {pending.reference.toUpperCase()}</>}
              {pending.action === 'rejected' && kind === 'withdrawal' && <><br />টাকা আবার ব্যবহারকারীর ওয়ালেটে ফেরত যাবে (লাইভ নিয়ম).</>}
              {pending.action === 'approved' && <><br />ব্যবহারকারীর ওয়ালেটে {taka(pending.row.paisa)} যোগ হবে.</>}
            </>
          ) : null
        }
        confirmLabel={pending?.action === 'rejected' ? "বাতিল" : 'Nishchit'}
        danger={pending?.action === 'rejected'}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}

function CashCard({
  row,
  kind,
  kycVerified,
  canManage,
  onSubmit,
}: {
  row: CashRequest;
  kind: CashKind;
  kycVerified: boolean | null;
  canManage: boolean;
  onSubmit: (action: Pending['action'], method: string | null, reference: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<string>('bkash');
  const [reference, setReference] = useState('');
  const [checked, setChecked] = useState(false);
  const withdrawal = kind === 'withdrawal';
  const due = !withdrawal || isDue(row.due_on);
  const kycBlocked = withdrawal && kycVerified === false;

  return (
    <Card className="grid gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-bold">{row.nickname ?? row.user_id.slice(0, 8)}</p>
          <p className="text-2xl font-bold tabular-nums">{taka(row.paisa)}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Badge tone={STATUS[row.status].tone}>{STATUS[row.status].label}</Badge>
          {withdrawal && kycVerified !== null && (
            <Badge tone={kycVerified ? 'ok' : 'danger'}>{kycVerified ? "পরিচয় যাচাই ok" : "পরিচয় যাচাই বাকি"}</Badge>
          )}
        </div>
      </div>
      <dl className="grid gap-1 text-sm text-ink-soft">
        <div>অনুরোধ: {dhakaTime(row.created_at)}</div>
        {row.account && <div className="break-all">{row.method ? METHODS[row.method] : '—'} · {row.account}</div>}
        {row.due_on && <div>উত্তোলন পরিশোধের দিন: {row.due_on}{!due && ' (ekhono asheni)'}</div>}
        {row.ref && <div>TrxID {row.ref}</div>}
      </dl>
      {canManage && row.status === 'pending' && !open && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={!due} onClick={() => setOpen(true)}>
            {withdrawal ? "পরিশোধিত রেকর্ড করুন" : "Joma অনুমোদন"}
          </Button>
          <Button variant="secondary" onClick={() => onSubmit('rejected', null, null)}>বাতিল</Button>
        </div>
      )}
      {canManage && row.status === 'pending' && open && (
        <form
          className="grid gap-3 rounded-xl bg-surface-2 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit(withdrawal ? 'paid' : 'approved', withdrawal ? null : method, reference.trim());
            setOpen(false);
          }}
        >
          {!withdrawal && (
            <Field label="পেমেন্ট মাধ্যম">
              <Select value={method} onChange={(e) => setMethod(e.target.value)}>
                {Object.entries(METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </Field>
          )}
          <Field label="পেমেন্ট TrxID" hint="4-40 তা ইংরেজি okkhor/shongkha">
            <Input required pattern={TRX_PATTERN} value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" required checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-1" />
            {withdrawal ? "Nirdharito অ্যাকাউন্টে ঠিক পরিমাণ টাকা pathiyechi." : "পেমেন্ট অ্যাপে ঠিক পরিমাণ joma হয়েছে."}
          </label>
          {kycBlocked && (
            <label className="flex items-start gap-2 text-sm font-semibold text-danger-ink">
              <input type="checkbox" required className="mt-1" />
              এই শ্রোতার পরিচয় যাচাই বাকি. Tobuo পাঠাচ্ছি (কারণে লিখুন keno).
            </label>
          )}
          <div className="flex gap-2">
            <Button type="submit">পরবর্তী ধাপ (কারণ)</Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>ফিরুন</Button>
          </div>
        </form>
      )}
    </Card>
  );
}
