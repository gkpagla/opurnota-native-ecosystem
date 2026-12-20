'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { recordClientAudit } from '@/src/lib/audit';
import { dhakaTime } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { Button, Card, cx, EmptyState, Field, Notice, PageHeader, Textarea } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

type Audience = 'a' | 'b';

interface NoticeRow {
  id: string;
  body: string;
  created_at: string;
}

const AUDIENCE: Record<Audience, string> = { a: "Guest", b: "Listener" };

export default function NoticesPage() {
  return (
    <RequirePermission permission="notices.manage">
      <Notices />
    </RequirePermission>
  );
}

function Notices() {
  const [audience, setAudience] = useState<Audience>('a');
  const [rows, setRows] = useState<NoticeRow[] | null>(null);
  const [body, setBody] = useState('');
  // Stable id per draft so a retry after a network error cannot publish twice (same as live admin).
  const [draftId, setDraftId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    setRows(null);
    const { data, error: loadError } = await getSupabase()
      .from('group_announcements')
      .select('id, body, created_at')
      .eq('audience', audience)
      .order('created_at', { ascending: false })
      .limit(50);
    if (loadError) setMessage({ tone: 'danger', text: "Could not load notices." });
    setRows((data as NoticeRow[] | null) ?? []);
  }, [audience]);

  useEffect(() => {
    void load();
  }, [load]);

  async function publish(reason: string) {
    const text = body.trim();
    if (!text) return;
    const id = draftId ?? crypto.randomUUID();
    setDraftId(id);
    setBusy(true);
    setError('');
    const { error: insertError } = await getSupabase().from('group_announcements').insert({ id, body: text, audience });
    if (insertError && insertError.code !== '23505') {
      setBusy(false);
      setError("Could not confirm publish. Try again (it will not double).");
      return;
    }
    const audited = await recordClientAudit({ action: 'notice.publish', targetType: 'notice', targetId: id, reason, after: { audience, body: text } });
    setBusy(false);
    setConfirming(false);
    setBody('');
    setDraftId(null);
    setMessage(audited ? { tone: 'ok', text: "Notice published." } : { tone: 'warn', text: "Notice published, but the audit record could not be written." });
    await load();
  }

  return (
    <>
      <PageHeader title="Notice board" description="Home notices for the Guest and Listener apps (live group_announcements). Shown immediately when published." />
      <div className="mb-4 inline-flex rounded-xl border border-line bg-surface p-1">
        {(Object.keys(AUDIENCE) as Audience[]).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={audience === key}
            onClick={() => { setAudience(key); setDraftId(null); setMessage(null); }}
            className={cx('rounded-lg px-4 py-2 text-sm font-semibold', audience === key ? 'bg-primary text-on-primary' : 'text-ink-soft')}
          >
            {AUDIENCE[key]}
          </button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card className="grid content-start gap-3">
          <Field label={`New notice: ${AUDIENCE[audience]}`} hint={`${body.trim().length}/2000`}>
            <Textarea rows={6} maxLength={2000} value={body} onChange={(e) => { setBody(e.target.value); setDraftId(null); }} />
          </Field>
          {message && <Notice tone={message.tone}>{message.text}</Notice>}
          <Button disabled={!body.trim()} onClick={() => setConfirming(true)}>Preview and publish</Button>
        </Card>
        <Card className="grid content-start gap-3">
          <h2 className="text-sm font-bold">Last 50</h2>
          {rows === null ? (
            <p role="status" className="text-sm text-ink-soft">Loading…</p>
          ) : rows.length === 0 ? (
            <EmptyState>No notices.</EmptyState>
          ) : (
            <ul className="grid gap-2">
              {rows.map((row) => (
                <li key={row.id} className="rounded-xl bg-surface-2 p-3 text-sm">
                  <p className="whitespace-pre-wrap break-words">{row.body}</p>
                  <p className="mt-1 text-xs text-ink-soft">{dhakaTime(row.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <ReasonDialog
        reasons={["গুরুত্বপূর্ণ তথ্য জানানো হচ্ছে", "আগের নোটিশ হালনাগাদ"]}
        open={confirming}
        title={`${AUDIENCE[audience]}Publish this notice?`}
        summary={<p className="whitespace-pre-wrap break-words">{body.trim()}</p>}
        confirmLabel="Publish"
        busy={busy}
        error={error}
        onConfirm={(reason) => void publish(reason)}
        onClose={() => { setConfirming(false); setError(''); }}
      />
    </>
  );
}
