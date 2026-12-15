'use client';

import { useCallback, useEffect, useState } from 'react';
import { dhakaTime, taka } from '../../lib/format';
import {
  loadReferrals,
  previewReferral,
  rewardErrorText,
  settleReferral,
  type ReferralPreview,
  type ReferralRow,
} from '../../lib/rewards';
import { Badge, Button, Card, cx, EmptyState, Notice } from '../../ui/primitives';
import { ReasonDialog } from '../../ui/ReasonDialog';

const FILTERS: Array<{ id: boolean | null; label: string }> = [
  { id: false, label: "নিষ্পত্তি করুন বাকি" },
  { id: true, label: "নিষ্পত্তি হয়েছে" },
  { id: null, label: "সব" },
];

/** D5 window + profit formula, D7 referrer's own sessions excluded, D11 referral cash waits for KYC. */
export function Referrals({ canManage }: { canManage: boolean }) {
  const [filter, setFilter] = useState<boolean | null>(false);
  const [rows, setRows] = useState<ReferralRow[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [previews, setPreviews] = useState<Record<string, ReferralPreview | 'error'>>({});
  const [pending, setPending] = useState<ReferralRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    setRows(null);
    const result = await loadReferrals(filter);
    if (result.state === 'missing') {
      setMissing(true);
      setRows([]);
      return;
    }
    if (result.state === 'error') setMessage({ tone: 'danger', text: "রেফারেল তালিকা লোড করা যায়নি." });
    setRows(result.state === 'ok' ? result.data ?? [] : []);
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function preview(row: ReferralRow) {
    const result = await previewReferral(row.referred_guest_id);
    setPreviews((p) => ({ ...p, [row.referred_guest_id]: result.state === 'ok' && result.data?.[0] ? result.data[0] : 'error' }));
  }

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true);
    setError('');
    const result = await settleReferral(pending.referred_guest_id, reason);
    setBusy(false);
    if (result.state !== 'ok') {
      setError(result.state === 'error' ? rewardErrorText(result.message) : 'RPC পাওয়া যায়নি।');
      return;
    }
    const amount = Number(result.data ?? 0);
    setMessage({
      tone: 'ok',
      text: amount > 0 ? `নিষ্পত্তি করুন হয়েছে: ${taka(amount)} আটক রাখা পুরস্কার toiri হয়েছে.` : 'নিষ্পত্তি হয়েছে। অবদান ধনাত্মক নয়, তাই পুরস্কার নেই।',
    });
    setPending(null);
    await load();
  }

  if (missing) {
    return <Notice tone="warn">v3_admin_referrals এই project-এ নেই. PR 8-er V3 মাইগ্রেশন (003, 005) প্রয়োগ করুন.</Notice>;
  }

  const now = Date.now();

  return (
    <div className="grid gap-4">
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Card className="p-0">
        <div className="flex flex-wrap gap-2 border-b border-line p-4">
          {FILTERS.map((f) => (
            <button
              key={f.label}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cx('rounded-lg border px-3 py-1.5 text-sm font-semibold', filter === f.id ? 'border-primary bg-primary text-on-primary' : 'border-line text-ink-soft')}
            >
              {f.label}
            </button>
          ))}
        </div>
        {rows === null ? (
          <p role="status" className="p-5 text-sm text-ink-soft">লোড হচ্ছে…</p>
        ) : rows.length === 0 ? (
          <div className="p-5"><EmptyState>কোনো রেফারেল নেই.</EmptyState></div>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((row) => {
              const windowOver = new Date(row.window_end).getTime() <= now;
              const p = previews[row.referred_guest_id];
              return (
                <li key={row.referred_guest_id} className="grid gap-3 px-5 py-4 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {row.guest_nickname ?? row.referred_guest_id.slice(0, 8)}
                        <span className="font-normal text-ink-soft"> ← {row.referrer_nickname ?? row.referrer_listener_id.slice(0, 8)} ({row.code})</span>
                      </p>
                      <p className="text-xs text-ink-soft">
                        নিবন্ধন {dhakaTime(row.registered_at)} · সময়সীমা শেষ {dhakaTime(row.window_end)}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {row.settled_at ? <Badge tone="ok">নিষ্পত্তি হয়েছে {dhakaTime(row.settled_at)}</Badge> : windowOver ? <Badge tone="primary">নিষ্পত্তি করুন ready</Badge> : <Badge>সময়সীমা চলছে</Badge>}
                        <Badge tone={row.referrer_kyc_verified ? 'ok' : 'warn'}>{row.referrer_kyc_verified ? "রেফারকারী পরিচয় যাচাই সম্পন্ন" : "রেফারকারী পরিচয় যাচাই বাকি"}</Badge>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="secondary" className="min-h-8 px-3 text-xs" onClick={() => void preview(row)}>হিসাব দেখুন</Button>
                      {canManage && !row.settled_at && (
                        <Button className="min-h-8 px-3 text-xs" disabled={!windowOver} onClick={() => setPending(row)}>নিষ্পত্তি করুন</Button>
                      )}
                    </div>
                  </div>
                  {p === 'error' && <p className="text-xs text-danger-ink">হিসাব লোড করা যায়নি.</p>}
                  {p && p !== 'error' && (
                    <dl className="grid grid-cols-2 gap-2 rounded-xl bg-surface-2 p-3 text-xs sm:grid-cols-6">
                      {[
                        ['Guest paid', p.usage_paisa],
                        ['Listener earning', -p.listener_paisa],
                        ['Expense', -p.expense_paisa],
                        ['Refund', -p.refund_paisa],
                        ['Contribution', p.contribution_paisa],
                        ['Reward', p.reward_paisa],
                      ].map(([label, value]) => (
                        <div key={label as string}>
                          <dt className="text-ink-soft">{label}</dt>
                          <dd className="font-semibold tabular-nums">{taka(Number(value))}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <p className="text-xs text-ink-soft">
        হিসাব: referred অতিথির নিবন্ধন থেকে সময়সীমা-er মধ্যে পরিশোধিত usage, রেফারকারী শ্রোতার নিজের সঙ্গে সেশন বাদ (D7). নিষ্পত্তি করুন হলে positive
        হলে আটক রাখা পুরস্কার হয়. রেফারেল পুরস্কার ওয়ালেটে যায় শুধু রেফারকারী পরিচয় যাচাই সম্পন্ন হলে (D11).
      </p>
      <ReasonDialog
        open={pending !== null}
        title="রেফারেল নিষ্পত্তি করুন করবেন?"
        summary={pending && (
          <p>
            {pending.guest_nickname ?? pending.referred_guest_id.slice(0, 8)} ← {pending.referrer_nickname ?? pending.referrer_listener_id.slice(0, 8)}. একবারই নিষ্পত্তি করুন
            হয়. পুরস্কার থাকলে আটক রাখা হবে.
          </p>
        )}
        confirmLabel="নিষ্পত্তি করুন"
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </div>
  );
}
