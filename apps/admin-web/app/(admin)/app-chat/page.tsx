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
  chatReportAction,
  type ChatReportRow,
  type ChatSettingsRow,
  type ChatSummary,
  type ChatSuspensionRow,
  type ChatViolationRow,
} from '@/src/lib/chat';
import { Badge, Button, Card, cx, EmptyState, Field, Input, Notice, PageHeader, Stat } from '@/src/ui/primitives';
import { ChatGiftCard } from '@/src/components/ChatGiftCard';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

type Tab = 'reports' | 'suspensions' | 'violations' | 'settings';
const TABS: { key: Tab; label: string }[] = [
  { key: 'reports', label: "Report" },
  { key: 'suspensions', label: "Suspension" },
  { key: 'violations', label: "Attempt to share a number or link" },
  { key: 'settings', label: "Price and rules" },
];

type Pending =
  | { kind: 'review'; row: ChatReportRow; status: 'actioned' | 'dismissed' }
  | { kind: 'act'; row: ChatReportRow; action: 'chat_suspend' | 'ban' | 'separate'; target: string; who: string }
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
    if (sum.state === 'missing') setNote({ tone: 'warn', text: "The paid chat migration (20261218000000) has not been applied yet." });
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
    else if (pending.kind === 'act') result = await chatReportAction(pending.row.id, pending.action, pending.target, reason);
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
    if (result.state !== 'ok') { setError(result.state === 'missing' ? 'The migration is not applied.' : chatAdminErrorText(result.message)); return; }
    setPending(null);
    setNote({ tone: 'ok', text: "Saved and written to the audit log." });
    await load();
  }

  const formValid = form !== null && parseTaka(form.guest) !== null && parseTaka(form.listener) !== null
    && /^\d{1,4}$/.test(form.free) && /^\d{1,3}$/.test(form.words) && Number(form.words) >= 1 && Number(form.words) <= 500
    && /^\d{1,3}$/.test(form.days) && Number(form.days) >= 1 && Number(form.days) <= 365;

  return (
    <>
      <PageHeader
        title="App chat"
        description="Paid live chat between Guests and Listeners. Guests pay per message. Listeners get a fixed number of free messages per day. The platform keeps the money. Sharing a number, email, link or outside app name gives a warning first, then a suspension. Support chat follows separate rules."
      />
      <div className="grid gap-4">
        {note && <Notice tone={note.tone}>{note.text}</Notice>}
        {settings && !settings.flagOn && <Notice tone="warn">The feature setting chat.paid_messages is off now, so chat does not show in the apps. Turn it on from the Feature settings page (staging only).</Notice>}
        {summary && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Today’s messages" value={summary.messagesToday} />
            <Stat label="Today’s earnings" value={taka(summary.revenueTodayPaisa)} hint={`30 days: ${taka(summary.revenue30dPaisa)}`} />
            <Stat label="Active chats" value={summary.activeChats} />
            <Stat label="Open reports / suspensions" value={`${summary.openReports} / ${summary.activeSuspensions}`} hint={`Violations in 7 days: ${summary.violations7d}`} />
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
              <Button variant={reportStatus === 'open' ? 'primary' : 'secondary'} onClick={() => setReportStatus('open')}>Open</Button>
              <Button variant={reportStatus === 'all' ? 'primary' : 'secondary'} onClick={() => setReportStatus('all')}>All</Button>
            </div>
            {!reports ? <p role="status" className="text-sm text-ink-soft">Loading…</p>
              : !reports.length ? <EmptyState>No reports.</EmptyState>
              : (
                <div className="grid gap-3 lg:grid-cols-2">
                  {reports.map((r) => (
                    <Card key={r.id} className="grid gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-bold">{r.reported_name ?? "Users"} <span className="text-sm font-normal text-ink-soft">({r.reported_role === 'a' ? "Guest" : "Listener"})</span></p>
                        <Badge tone={r.status === 'open' ? 'warn' : r.status === 'actioned' ? 'danger' : 'neutral'}>{r.status}</Badge>
                      </div>
                      <p className="text-sm"><b>{CHAT_CATEGORY_LABELS[r.category] ?? r.category}</b> · filed a report {r.reporter_name ?? "Users"} · {dhakaTime(r.created_at)}</p>
                      {r.message_body && <p className="rounded-lg bg-surface-2 p-2 text-sm">“{r.message_body}”</p>}
                      {r.details && <p className="text-sm text-ink-soft">{r.details}</p>}
                      <p className="text-xs text-ink-soft">Violations: {r.reported_violations} times{r.reported_suspended_until ? ` · chat off ${dhakaTime(r.reported_suspended_until)} until` : ''}</p>
                      {r.review_note && <p className="text-xs text-ink-soft">Review: {r.review_note}</p>}
                      {canManage && (
                        <div className="flex flex-wrap gap-2">
                          {r.status === 'open' && (['a', 'b'] as const).map((role) => {
                            const label = role === 'a' ? 'Guest' : 'Shrota';
                            const target = r.reported_role === role ? r.reported_id : r.reporter_id;
                            return (
                              <span key={role} className="contents">
                                <Button onClick={() => setPending({ kind: 'act', row: r, action: 'chat_suspend', target, who: label })}>{label} chat 7 din suspend</Button>
                                <Button variant="danger" onClick={() => setPending({ kind: 'act', row: r, action: 'ban', target, who: label })}>{label} account bondho</Button>
                              </span>
                            );
                          })}
                          {r.status === 'open' && <Button onClick={() => setPending({ kind: 'act', row: r, action: 'separate', target: r.reported_id, who: 'Both' })}>Dujoner call o message bondho</Button>}
                          {r.status === 'open' && <Button variant="secondary" onClick={() => setPending({ kind: 'review', row: r, status: 'dismissed' })}>Dismiss</Button>}
                        </div>
                      )}
                    </Card>
                  ))}
                </div>
              )}
          </>
        )}

        {tab === 'suspensions' && (
          !suspensions ? <p role="status" className="text-sm text-ink-soft">Loading…</p>
            : !suspensions.length ? <EmptyState>No chat suspensions right now.</EmptyState>
            : (
              <div className="grid gap-3 lg:grid-cols-2">
                {suspensions.map((s) => (
                  <Card key={s.id} className="grid gap-2">
                    <p className="font-bold">{s.nickname ?? "Users"} <span className="text-sm font-normal text-ink-soft">({s.role === 'a' ? "Guest" : "Listener"})</span></p>
                    <p className="text-sm">{dhakaTime(s.starts_at)} from {dhakaTime(s.ends_at)} until</p>
                    <p className="text-sm text-ink-soft">{s.automatic ? `Automatic: ${s.reason.replace('contact_', '')} Share` : `Admin: ${s.reason}`}</p>
                    {canManage && <Button variant="secondary" onClick={() => setPending({ kind: 'lift', userId: s.user_id, name: s.nickname ?? 'User' })}>Lift suspension</Button>}
                  </Card>
                ))}
              </div>
            )
        )}

        {tab === 'violations' && (
          !violations ? <p role="status" className="text-sm text-ink-soft">Loading…</p>
            : !violations.length ? <EmptyState>No attempts.</EmptyState>
            : (
              <Card className="overflow-x-auto p-0">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-ink-soft"><th className="p-3">Time</th><th className="p-3">Users</th><th className="p-3">Key</th><th className="p-3">Message</th><th className="p-3">Result</th></tr></thead>
                  <tbody>
                    {violations.map((v) => (
                      <tr key={v.id} className="border-t border-line">
                        <td className="p-3 whitespace-nowrap">{dhakaTime(v.created_at)}</td>
                        <td className="p-3">{v.nickname ?? "Users"} ({v.role === 'a' ? "Guest" : "Listener"})</td>
                        <td className="p-3">{CHAT_KIND_LABELS[v.kind]}</td>
                        <td className="p-3 max-w-xs break-words">{v.body}</td>
                        <td className="p-3"><Badge tone={v.outcome === 'warning' ? 'warn' : 'danger'}>{v.outcome === 'warning' ? "Warning" : "Suspended"}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            )
        )}

        {tab === 'settings' && form && (
          <Card className="grid gap-4">
            {!canRates && <Notice>Changing prices requires the Owner or Finance role. You can only view.</Notice>}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Guest: each message (৳)"><Input inputMode="decimal" value={form.guest} disabled={!canRates} onChange={(e) => setForm({ ...form, guest: e.target.value })} /></Field>
              <Field label="Listener: each message after free ones run out (৳)"><Input inputMode="decimal" value={form.listener} disabled={!canRates} onChange={(e) => setForm({ ...form, listener: e.target.value })} /></Field>
              <Field label="Listener: free messages per day" hint="Resets at 12 midnight (Dhaka)"><Input inputMode="numeric" value={form.free} disabled={!canRates} onChange={(e) => setForm({ ...form, free: e.target.value })} /></Field>
              <Field label="Maximum words per message"><Input inputMode="numeric" value={form.words} disabled={!canRates} onChange={(e) => setForm({ ...form, words: e.target.value })} /></Field>
              <Field label="Suspension duration"><Input inputMode="numeric" value={form.days} disabled={!canRates} onChange={(e) => setForm({ ...form, days: e.target.value })} /></Field>
              <Field label="Warning only the first time">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={form.warnFirst} disabled={!canRates} onChange={(e) => setForm({ ...form, warnFirst: e.target.checked })} />
                  {form.warnFirst ? "Yes, warning the first time" : "No, suspension on the first offence"}
                </label>
              </Field>
            </div>
            {canRates && <Button disabled={!formValid} onClick={() => form && setPending({ kind: 'settings', next: form })}>Save</Button>}
            {settings && <p className="text-xs text-ink-soft">Last change: {dhakaTime(settings.updatedAt)}</p>}
          </Card>
        )}
        {tab === 'settings' && <ChatGiftCard disabled={!canRates} />}
      </div>

      <ReasonDialog
        reasons={pending?.kind === "act" ? ["রিপোর্টের তথ্য যাচাই করে ব্যবস্থা নেওয়া হয়েছে", "নিয়ম ভঙ্গের প্রমাণ পাওয়া গেছে"] : pending?.kind === "review" ? ["রিপোর্টের তথ্য পর্যালোচনা করা হয়েছে"] : pending?.kind === "suspend" ? ["চ্যাটের নীতি লঙ্ঘন"] : pending?.kind === "lift" ? ["চ্যাট পর্যালোচনা সম্পন্ন"] : ["চ্যাটের সেটিংস হালনাগাদ"]}
        open={pending !== null}
        title={pending?.kind === 'act' ? (pending.action === 'chat_suspend' ? 'Suspend chat for 7 days' : pending.action === 'ban' ? 'Close the full account' : 'Stop calls and messages between the two') : pending?.kind === 'review' ? "Report review" : pending?.kind === 'suspend' ? "Chat suspended" : pending?.kind === 'lift' ? "Lift suspension" : "Change chat price and rules"}
        summary={pending?.kind === 'act' ? `${pending.who}: both people get an inbox message and the report is marked Action taken.` : pending?.kind === 'review' ? `${pending.row.reported_name ?? "Users"}: ${pending.status === 'actioned' ? 'Action taken' : 'Dismiss'}`
          : pending?.kind === 'suspend' ? (
            <span className="grid gap-2">
              <span>{pending.name}chat will be off (calls/bookings continue).</span>
              <label className="flex items-center gap-2">days:
                <Input className="w-24" inputMode="numeric" value={String(pending.days)} onChange={(e) => setPending({ ...pending, days: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
              </label>
            </span>
          )
          : pending?.kind === 'lift' ? `${pending.name}chat will be turned back on.`
          : pending?.kind === 'settings' ? `Guest ৳${pending.next.guest}, Listener ৳${pending.next.listener}, free ${pending.next.free}/day, ${pending.next.words} words, suspension ${pending.next.days} days.` : ''}
        confirmLabel="Confirm"
        danger={pending?.kind === 'suspend' || pending?.kind === 'act'}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}
