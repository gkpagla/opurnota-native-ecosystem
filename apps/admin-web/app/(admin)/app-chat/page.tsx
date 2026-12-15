'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime, parseTaka, taka } from '@/src/lib/format';
import {
  CHAT_CATEGORY_LABELS,
  CHAT_KIND_LABELS,
  chatAdminErrorText,
  liftChatSuspension,
  loadChatReports,
  loadChatSettings,
  loadChatSummary,
  loadChatSuspensions,
  loadChatViolations,
  reviewChatReport,
  saveChatSettings,
  suspendChat,
  type ChatReportRow,
  type ChatSettingsRow,
  type ChatSummary,
  type ChatSuspensionRow,
  type ChatViolationRow,
} from '@/src/lib/chat';
import { Badge, Button, Card, cx, EmptyState, Field, Input, Notice, PageHeader, Stat } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

type Tab = 'reports' | 'suspensions' | 'violations' | 'settings';
const TABS: { key: Tab; label: string }[] = [
  { key: 'reports', label: "প্রতিবেদন" },
  { key: 'suspensions', label: "স্থগিতাদেশ" },
  { key: 'violations', label: "নম্বর বা লিংক দেওয়ার চেষ্টা" },
  { key: 'settings', label: "মূল্য ও নিয়ম" },
];

type Pending =
  | { kind: 'review'; row: ChatReportRow; status: 'actioned' | 'dismissed' }
  | { kind: 'suspend'; userId: string; name: string; days: number }
  | { kind: 'lift'; userId: string; name: string }
  | { kind: 'settings'; next: ChatSettingsForm };

interface ChatSettingsForm { guest: string; listener: string; free: string; words: string; days: string; warnFirst: boolean }

export default function AppChatPage() {
  return (
    <RequirePermission permission="users.read">
      <AppChat />
    </RequirePermission>
  );
}

function AppChat() {
  const { can } = useAdminSession();
  const canManage = can('users.manage');
  const canRates = can('rates.manage');
  const [tab, setTab] = useState<Tab>('reports');
  const [summary, setSummary] = useState<ChatSummary | null>(null);
  const [settings, setSettings] = useState<ChatSettingsRow | null>(null);
  const [reports, setReports] = useState<ChatReportRow[] | null>(null);
  const [reportStatus, setReportStatus] = useState<'open' | 'all'>('open');
  const [suspensions, setSuspensions] = useState<ChatSuspensionRow[] | null>(null);
  const [violations, setViolations] = useState<ChatViolationRow[] | null>(null);
  const [form, setForm] = useState<ChatSettingsForm | null>(null);
  const [note, setNote] = useState<{ tone: 'ok' | 'warn' | 'danger'; text: string } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [sum, set, rep, sus, vio] = await Promise.all([
      loadChatSummary(), loadChatSettings(), loadChatReports(reportStatus), loadChatSuspensions(true), loadChatViolations(),
    ]);
    if (sum.state === 'missing') setNote({ tone: 'warn', text: "মূল্যযুক্ত চ্যাটের মাইগ্রেশন (20261218000000) এখনও প্রয়োগ করা হয়নি।" });
    setSummary(sum.state === 'ok' ? sum.data : null);
    if (set.state === 'ok') {
      setSettings(set.data);
      setForm({
        guest: String(set.data.guestPricePaisa / 100), listener: String(set.data.listenerPricePaisa / 100),
        free: String(set.data.listenerFreePerDay), words: String(set.data.maxWords), days: String(set.data.suspensionDays), warnFirst: set.data.warnFirst,
      });
    }
    setReports(rep.state === 'ok' ? rep.data ?? [] : []);
    setSuspensions(sus.state === 'ok' ? sus.data ?? [] : []);
    setViolations(vio.state === 'ok' ? vio.data ?? [] : []);
  }, [reportStatus]);

  useEffect(() => { void load(); }, [load]);

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true); setError('');
    let result;
    if (pending.kind === 'review') result = await reviewChatReport(pending.row.id, pending.status, reason);
    else if (pending.kind === 'suspend') result = await suspendChat(pending.userId, pending.days, reason);
    else if (pending.kind === 'lift') result = await liftChatSuspension(pending.userId, reason);
    else {
      const f = pending.next;
      const guest = parseTaka(f.guest); const listener = parseTaka(f.listener);
      result = guest === null || listener === null
        ? { state: 'error' as const, message: 'bad price' }
        : await saveChatSettings({ guestPricePaisa: guest, listenerPricePaisa: listener, listenerFreePerDay: Number(f.free),
            maxWords: Number(f.words), suspensionDays: Number(f.days), warnFirst: f.warnFirst }, reason);
    }
    setBusy(false);
    if (result.state !== 'ok') { setError(result.state === 'missing' ? 'মাইগ্রেশন প্রয়োগ করা হয়নি।' : chatAdminErrorText(result.message)); return; }
    setPending(null);
    setNote({ tone: 'ok', text: "সংরক্ষণ হয়েছে, নিরীক্ষা লগে লেখা হয়েছে." });
    await load();
  }

  const formValid = form !== null && parseTaka(form.guest) !== null && parseTaka(form.listener) !== null
    && /^\d{1,4}$/.test(form.free) && /^\d{1,3}$/.test(form.words) && Number(form.words) >= 1 && Number(form.words) <= 500
    && /^\d{1,3}$/.test(form.days) && Number(form.days) >= 1 && Number(form.days) <= 365;

  return (
    <>
      <PageHeader
        title="অ্যাপ চ্যাট"
        description="অতিথি ও শ্রোতার মূল্যযুক্ত লাইভ চ্যাট। অতিথি প্রতি বার্তায় মূল্য দেন। শ্রোতা দৈনিক নির্ধারিত সংখ্যক বার্তা বিনামূল্যে পাঠাতে পারেন। টাকা প্ল্যাটফর্ম পায়। নম্বর, ইমেইল, লিংক বা বাইরের অ্যাপের নাম দিলে প্রথমবার সতর্কতা, পরে স্থগিতাদেশ প্রযোজ্য। সহায়তা চ্যাটের নিয়ম আলাদা।"
      />
      <div className="grid gap-4">
        {note && <Notice tone={note.tone}>{note.text}</Notice>}
        {settings && !settings.flagOn && <Notice tone="warn">ফিচার সেটিং chat.paid_messages এখন বন্ধ, তাই অ্যাপে চ্যাট দেখায় না. ফিচার সেটিংস পৃষ্ঠা থেকে চালু করুন (শুধু স্টেজিং).</Notice>}
        {summary && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="আজকের বার্তা" value={summary.messagesToday} />
            <Stat label="আজকের আয়" value={taka(summary.revenueTodayPaisa)} hint={`30 দিন: ${taka(summary.revenue30dPaisa)}`} />
            <Stat label="চালু চ্যাট" value={summary.activeChats} />
            <Stat label="খোলা প্রতিবেদন / স্থগিতাদেশ" value={`${summary.openReports} / ${summary.activeSuspensions}`} hint={`7 দিনে নিয়ম ভঙ্গ: ${summary.violations7d}`} />
          </div>
        )}

        <div className="inline-flex flex-wrap rounded-xl border border-line bg-surface p-1">
          {TABS.map((t) => (
            <button key={t.key} type="button" aria-pressed={tab === t.key} onClick={() => setTab(t.key)}
              className={cx('rounded-lg px-4 py-2 text-sm font-semibold', tab === t.key ? 'bg-primary text-on-primary' : 'text-ink-soft hover:text-ink')}>
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'reports' && (
          <>
            <div className="flex gap-2">
              <Button variant={reportStatus === 'open' ? 'primary' : 'secondary'} onClick={() => setReportStatus('open')}>খোলা</Button>
              <Button variant={reportStatus === 'all' ? 'primary' : 'secondary'} onClick={() => setReportStatus('all')}>সব</Button>
            </div>
            {!reports ? <p role="status" className="text-sm text-ink-soft">লোড হচ্ছে…</p>
              : !reports.length ? <EmptyState>কোনো প্রতিবেদন নেই.</EmptyState>
              : (
                <div className="grid gap-3 lg:grid-cols-2">
                  {reports.map((r) => (
                    <Card key={r.id} className="grid gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-bold">{r.reported_name ?? "ব্যবহারকারী"} <span className="text-sm font-normal text-ink-soft">({r.reported_role === 'a' ? "অতিথি" : "শ্রোতা"})</span></p>
                        <Badge tone={r.status === 'open' ? 'warn' : r.status === 'actioned' ? 'danger' : 'neutral'}>{r.status}</Badge>
                      </div>
                      <p className="text-sm"><b>{CHAT_CATEGORY_LABELS[r.category] ?? r.category}</b> · প্রতিবেদন দিয়েছেন {r.reporter_name ?? "ব্যবহারকারী"} · {dhakaTime(r.created_at)}</p>
                      {r.message_body && <p className="rounded-lg bg-surface-2 p-2 text-sm">“{r.message_body}”</p>}
                      {r.details && <p className="text-sm text-ink-soft">{r.details}</p>}
                      <p className="text-xs text-ink-soft">নিয়ম ভঙ্গ: {r.reported_violations} বার{r.reported_suspended_until ? ` · চ্যাট বন্ধ ${dhakaTime(r.reported_suspended_until)} পর্যন্ত` : ''}</p>
                      {r.review_note && <p className="text-xs text-ink-soft">পর্যালোচনা: {r.review_note}</p>}
                      {canManage && (
                        <div className="flex flex-wrap gap-2">
                          {r.status === 'open' && <Button onClick={() => setPending({ kind: 'review', row: r, status: 'actioned' })}>ব্যবস্থা নিলাম</Button>}
                          {r.status === 'open' && <Button variant="secondary" onClick={() => setPending({ kind: 'review', row: r, status: 'dismissed' })}>খারিজ</Button>}
                          {!r.reported_suspended_until && <Button variant="danger" onClick={() => setPending({ kind: 'suspend', userId: r.reported_id, name: r.reported_name ?? 'User', days: settings?.suspensionDays ?? 7 })}>চ্যাট স্থগিত</Button>}
                        </div>
                      )}
                    </Card>
                  ))}
                </div>
              )}
          </>
        )}

        {tab === 'suspensions' && (
          !suspensions ? <p role="status" className="text-sm text-ink-soft">লোড হচ্ছে…</p>
            : !suspensions.length ? <EmptyState>এখন কোনো চ্যাট স্থগিতাদেশ নেই.</EmptyState>
            : (
              <div className="grid gap-3 lg:grid-cols-2">
                {suspensions.map((s) => (
                  <Card key={s.id} className="grid gap-2">
                    <p className="font-bold">{s.nickname ?? "ব্যবহারকারী"} <span className="text-sm font-normal text-ink-soft">({s.role === 'a' ? "অতিথি" : "শ্রোতা"})</span></p>
                    <p className="text-sm">{dhakaTime(s.starts_at)} থেকে {dhakaTime(s.ends_at)} পর্যন্ত</p>
                    <p className="text-sm text-ink-soft">{s.automatic ? `স্বয়ংক্রিয়ভাবে: ${s.reason.replace('contact_', '')} অংশ` : `অ্যাডমিন: ${s.reason}`}</p>
                    {canManage && <Button variant="secondary" onClick={() => setPending({ kind: 'lift', userId: s.user_id, name: s.nickname ?? 'User' })}>স্থগিতাদেশ তুলে দিন</Button>}
                  </Card>
                ))}
              </div>
            )
        )}

        {tab === 'violations' && (
          !violations ? <p role="status" className="text-sm text-ink-soft">লোড হচ্ছে…</p>
            : !violations.length ? <EmptyState>কোনো চেষ্টা নেই.</EmptyState>
            : (
              <Card className="overflow-x-auto p-0">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-ink-soft"><th className="p-3">সময়</th><th className="p-3">ব্যবহারকারী</th><th className="p-3">কী</th><th className="p-3">বার্তা</th><th className="p-3">ফল</th></tr></thead>
                  <tbody>
                    {violations.map((v) => (
                      <tr key={v.id} className="border-t border-line">
                        <td className="p-3 whitespace-nowrap">{dhakaTime(v.created_at)}</td>
                        <td className="p-3">{v.nickname ?? "ব্যবহারকারী"} ({v.role === 'a' ? "অতিথি" : "শ্রোতা"})</td>
                        <td className="p-3">{CHAT_KIND_LABELS[v.kind]}</td>
                        <td className="p-3 max-w-xs break-words">{v.body}</td>
                        <td className="p-3"><Badge tone={v.outcome === 'warning' ? 'warn' : 'danger'}>{v.outcome === 'warning' ? "সতর্কতা" : "স্থগিত"}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            )
        )}

        {tab === 'settings' && form && (
          <Card className="grid gap-4">
            {!canRates && <Notice>মূল্য বদলাতে মালিক বা অর্থ বিভাগ ভূমিকা লাগবে. আপনি শুধু দেখতে পারবেন.</Notice>}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="অতিথি: প্রতিটি বার্তা (৳)"><Input inputMode="decimal" value={form.guest} disabled={!canRates} onChange={(e) => setForm({ ...form, guest: e.target.value })} /></Field>
              <Field label="শ্রোতা: বিনামূল্যে শেষ হলে প্রতিটি বার্তা (৳)"><Input inputMode="decimal" value={form.listener} disabled={!canRates} onChange={(e) => setForm({ ...form, listener: e.target.value })} /></Field>
              <Field label="শ্রোতা: প্রতিদিন বিনামূল্যে বার্তা" hint="রাত 12 টায় (Dhaka) নতুন করে শুরু"><Input inputMode="numeric" value={form.free} disabled={!canRates} onChange={(e) => setForm({ ...form, free: e.target.value })} /></Field>
              <Field label="বার্তায় সর্বোচ্চ শব্দ"><Input inputMode="numeric" value={form.words} disabled={!canRates} onChange={(e) => setForm({ ...form, words: e.target.value })} /></Field>
              <Field label="স্থগিতাদেশ কত দিন"><Input inputMode="numeric" value={form.days} disabled={!canRates} onChange={(e) => setForm({ ...form, days: e.target.value })} /></Field>
              <Field label="প্রথমবার শুধু সতর্কতা">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={form.warnFirst} disabled={!canRates} onChange={(e) => setForm({ ...form, warnFirst: e.target.checked })} />
                  {form.warnFirst ? "Ha, প্রথমবার সতর্কতা" : "না, প্রথমবার-i স্থগিতাদেশ"}
                </label>
              </Field>
            </div>
            {canRates && <Button disabled={!formValid} onClick={() => form && setPending({ kind: 'settings', next: form })}>সংরক্ষণ করুন</Button>}
            {settings && <p className="text-xs text-ink-soft">শেষ বদল: {dhakaTime(settings.updatedAt)}</p>}
          </Card>
        )}
      </div>

      <ReasonDialog
        open={pending !== null}
        title={pending?.kind === 'review' ? "প্রতিবেদন পর্যালোচনা" : pending?.kind === 'suspend' ? "চ্যাট স্থগিত" : pending?.kind === 'lift' ? "স্থগিতাদেশ তুলে দেওয়া" : "চ্যাটের মূল্য ও নিয়ম পরিবর্তন"}
        summary={pending?.kind === 'review' ? `${pending.row.reported_name ?? "ব্যবহারকারী"}: ${pending.status === 'actioned' ? 'ব্যবস্থা নেওয়া হয়েছে' : 'খারিজ'}`
          : pending?.kind === 'suspend' ? (
            <span className="grid gap-2">
              <span>{pending.name}-er চ্যাট বন্ধ হবে (call/booking চলবে).</span>
              <label className="flex items-center gap-2">দিন:
                <Input className="w-24" inputMode="numeric" value={String(pending.days)} onChange={(e) => setPending({ ...pending, days: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
              </label>
            </span>
          )
          : pending?.kind === 'lift' ? `${pending.name}-এর চ্যাট আবার চালু হবে।`
          : pending?.kind === 'settings' ? `অতিথি ৳${pending.next.guest}, শ্রোতা ৳${pending.next.listener}, বিনামূল্যে ${pending.next.free}/দিন, ${pending.next.words} শব্দ, স্থগিতাদেশ ${pending.next.days} দিন.` : ''}
        confirmLabel="নিশ্চিত করুন"
        danger={pending?.kind === 'suspend'}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}
