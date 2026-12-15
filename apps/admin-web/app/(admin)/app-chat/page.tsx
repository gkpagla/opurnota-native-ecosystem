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
  { key: 'reports', label: 'Report' },
  { key: 'suspensions', label: 'Suspension' },
  { key: 'violations', label: 'Number/link chesta' },
  { key: 'settings', label: 'Dam o niyom' },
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
    if (sum.state === 'missing') setNote({ tone: 'warn', text: 'Paid chat migration (20261218000000) ekhono apply hoy nai.' });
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
    if (result.state !== 'ok') { setError(result.state === 'missing' ? 'Migration apply hoy nai.' : chatAdminErrorText(result.message)); return; }
    setPending(null);
    setNote({ tone: 'ok', text: 'Save hoyeche, audit log-e lekha hoyeche.' });
    await load();
  }

  const formValid = form !== null && parseTaka(form.guest) !== null && parseTaka(form.listener) !== null
    && /^\d{1,4}$/.test(form.free) && /^\d{1,3}$/.test(form.words) && Number(form.words) >= 1 && Number(form.words) <= 500
    && /^\d{1,3}$/.test(form.days) && Number(form.days) >= 1 && Number(form.days) <= 365;

  return (
    <>
      <PageHeader
        title="App chat"
        description="Guest-Listener paid live chat. Guest protiti message-e dam dey, Listener protidin kichu message free pay, tarpor dam. Sob taka platform-er. Chat-e kono number/digit, email, link, baire app-er nam jay na: prothombar sotorkota, tarpor suspension. Support chat-e ei niyom nei."
      />
      <div className="grid gap-4">
        {note && <Notice tone={note.tone}>{note.text}</Notice>}
        {settings && !settings.flagOn && <Notice tone="warn">Flag chat.paid_messages ekhon OFF, tai app-e chat dekhay na. Feature flags page theke chalu korun (shudhu staging).</Notice>}
        {summary && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Aajker message" value={summary.messagesToday} />
            <Stat label="Aajker aay" value={taka(summary.revenueTodayPaisa)} hint={`30 din: ${taka(summary.revenue30dPaisa)}`} />
            <Stat label="Chalu chat" value={summary.activeChats} />
            <Stat label="Open report / suspension" value={`${summary.openReports} / ${summary.activeSuspensions}`} hint={`7 dine niyom bhongo: ${summary.violations7d}`} />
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
              <Button variant={reportStatus === 'all' ? 'primary' : 'secondary'} onClick={() => setReportStatus('all')}>Sob</Button>
            </div>
            {!reports ? <p role="status" className="text-sm text-ink-soft">Load hocche…</p>
              : !reports.length ? <EmptyState>Kono report nei.</EmptyState>
              : (
                <div className="grid gap-3 lg:grid-cols-2">
                  {reports.map((r) => (
                    <Card key={r.id} className="grid gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-bold">{r.reported_name ?? 'User'} <span className="text-sm font-normal text-ink-soft">({r.reported_role === 'a' ? 'Guest' : 'Listener'})</span></p>
                        <Badge tone={r.status === 'open' ? 'warn' : r.status === 'actioned' ? 'danger' : 'neutral'}>{r.status}</Badge>
                      </div>
                      <p className="text-sm"><b>{CHAT_CATEGORY_LABELS[r.category] ?? r.category}</b> · report korechen {r.reporter_name ?? 'user'} · {dhakaTime(r.created_at)}</p>
                      {r.message_body && <p className="rounded-lg bg-surface-2 p-2 text-sm">“{r.message_body}”</p>}
                      {r.details && <p className="text-sm text-ink-soft">{r.details}</p>}
                      <p className="text-xs text-ink-soft">Niyom bhongo: {r.reported_violations} bar{r.reported_suspended_until ? ` · chat bondho ${dhakaTime(r.reported_suspended_until)} porjonto` : ''}</p>
                      {r.review_note && <p className="text-xs text-ink-soft">Review: {r.review_note}</p>}
                      {canManage && (
                        <div className="flex flex-wrap gap-2">
                          {r.status === 'open' && <Button onClick={() => setPending({ kind: 'review', row: r, status: 'actioned' })}>Bebostha nilam</Button>}
                          {r.status === 'open' && <Button variant="secondary" onClick={() => setPending({ kind: 'review', row: r, status: 'dismissed' })}>Khariz</Button>}
                          {!r.reported_suspended_until && <Button variant="danger" onClick={() => setPending({ kind: 'suspend', userId: r.reported_id, name: r.reported_name ?? 'User', days: settings?.suspensionDays ?? 7 })}>Chat suspend</Button>}
                        </div>
                      )}
                    </Card>
                  ))}
                </div>
              )}
          </>
        )}

        {tab === 'suspensions' && (
          !suspensions ? <p role="status" className="text-sm text-ink-soft">Load hocche…</p>
            : !suspensions.length ? <EmptyState>Ekhon kono chat suspension nei.</EmptyState>
            : (
              <div className="grid gap-3 lg:grid-cols-2">
                {suspensions.map((s) => (
                  <Card key={s.id} className="grid gap-2">
                    <p className="font-bold">{s.nickname ?? 'User'} <span className="text-sm font-normal text-ink-soft">({s.role === 'a' ? 'Guest' : 'Listener'})</span></p>
                    <p className="text-sm">{dhakaTime(s.starts_at)} theke {dhakaTime(s.ends_at)} porjonto</p>
                    <p className="text-sm text-ink-soft">{s.automatic ? `Auto: ${s.reason.replace('contact_', '')} share` : `Admin: ${s.reason}`}</p>
                    {canManage && <Button variant="secondary" onClick={() => setPending({ kind: 'lift', userId: s.user_id, name: s.nickname ?? 'User' })}>Suspension tule din</Button>}
                  </Card>
                ))}
              </div>
            )
        )}

        {tab === 'violations' && (
          !violations ? <p role="status" className="text-sm text-ink-soft">Load hocche…</p>
            : !violations.length ? <EmptyState>Kono chesta nei.</EmptyState>
            : (
              <Card className="overflow-x-auto p-0">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-ink-soft"><th className="p-3">Somoy</th><th className="p-3">User</th><th className="p-3">Ki</th><th className="p-3">Message</th><th className="p-3">Fol</th></tr></thead>
                  <tbody>
                    {violations.map((v) => (
                      <tr key={v.id} className="border-t border-line">
                        <td className="p-3 whitespace-nowrap">{dhakaTime(v.created_at)}</td>
                        <td className="p-3">{v.nickname ?? 'User'} ({v.role === 'a' ? 'Guest' : 'Listener'})</td>
                        <td className="p-3">{CHAT_KIND_LABELS[v.kind]}</td>
                        <td className="p-3 max-w-xs break-words">{v.body}</td>
                        <td className="p-3"><Badge tone={v.outcome === 'warning' ? 'warn' : 'danger'}>{v.outcome === 'warning' ? 'Sotorkota' : 'Suspend'}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            )
        )}

        {tab === 'settings' && form && (
          <Card className="grid gap-4">
            {!canRates && <Notice>Dam bodlate Owner ba Finance role lagbe. Apni shudhu dekhte parben.</Notice>}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Guest: protiti message (৳)"><Input inputMode="decimal" value={form.guest} disabled={!canRates} onChange={(e) => setForm({ ...form, guest: e.target.value })} /></Field>
              <Field label="Listener: free shesh hole protiti message (৳)"><Input inputMode="decimal" value={form.listener} disabled={!canRates} onChange={(e) => setForm({ ...form, listener: e.target.value })} /></Field>
              <Field label="Listener: protidin free message" hint="Raat 12 tay (Dhaka) notun kore shuru"><Input inputMode="numeric" value={form.free} disabled={!canRates} onChange={(e) => setForm({ ...form, free: e.target.value })} /></Field>
              <Field label="Message-e sorbochcho shobdo"><Input inputMode="numeric" value={form.words} disabled={!canRates} onChange={(e) => setForm({ ...form, words: e.target.value })} /></Field>
              <Field label="Suspension koto din"><Input inputMode="numeric" value={form.days} disabled={!canRates} onChange={(e) => setForm({ ...form, days: e.target.value })} /></Field>
              <Field label="Prothombar shudhu sotorkota">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={form.warnFirst} disabled={!canRates} onChange={(e) => setForm({ ...form, warnFirst: e.target.checked })} />
                  {form.warnFirst ? 'Ha, prothombar sotorkota' : 'Na, prothombar-i suspension'}
                </label>
              </Field>
            </div>
            {canRates && <Button disabled={!formValid} onClick={() => form && setPending({ kind: 'settings', next: form })}>Save korun</Button>}
            {settings && <p className="text-xs text-ink-soft">Shesh bodol: {dhakaTime(settings.updatedAt)}</p>}
          </Card>
        )}
      </div>

      <ReasonDialog
        open={pending !== null}
        title={pending?.kind === 'review' ? 'Report review' : pending?.kind === 'suspend' ? 'Chat suspend' : pending?.kind === 'lift' ? 'Suspension tule deya' : 'Chat dam/niyom bodol'}
        summary={pending?.kind === 'review' ? `${pending.row.reported_name ?? 'User'}: ${pending.status === 'actioned' ? 'bebostha neya hoyeche' : 'khariz'}`
          : pending?.kind === 'suspend' ? (
            <span className="grid gap-2">
              <span>{pending.name}-er chat bondho hobe (call/booking cholbe).</span>
              <label className="flex items-center gap-2">Din:
                <Input className="w-24" inputMode="numeric" value={String(pending.days)} onChange={(e) => setPending({ ...pending, days: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
              </label>
            </span>
          )
          : pending?.kind === 'lift' ? `${pending.name}-er chat abar chalu hobe.`
          : pending?.kind === 'settings' ? `Guest ৳${pending.next.guest}, Listener ৳${pending.next.listener}, free ${pending.next.free}/din, ${pending.next.words} shobdo, suspension ${pending.next.days} din.` : ''}
        confirmLabel="Confirm"
        danger={pending?.kind === 'suspend'}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}
