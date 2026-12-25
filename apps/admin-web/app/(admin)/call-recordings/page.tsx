'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { Badge, Button, Card, EmptyState, Field, Notice, PageHeader, Switch, Textarea } from '@/src/ui/primitives';
import { downloadRecording, loadRecordings, loadSettings, recorderConfigured, saveSettings, type RecordingRow, type RecordingSettings } from '@/src/lib/call-recordings';

export default function CallRecordingsPage() {
  return <RequirePermission permission="settings.manage"><CallRecordings /></RequirePermission>;
}

const when = (v: string | null) => (v ? new Date(v).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' }) : '—');

function CallRecordings() {
  const [settings, setSettings] = useState<RecordingSettings | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [notice, setNotice] = useState('');
  const [reason, setReason] = useState('');
  const [rows, setRows] = useState<RecordingRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const s = await loadSettings();
      setSettings(s); setEnabled(s.enabled); setNotice(s.notice);
      setRows(await loadRecordings());
    } catch {
      setNote({ tone: 'danger', text: 'Could not load. The recording database update may not be applied yet.' });
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  async function save() {
    if (busy) return;
    setBusy(true); setNote(null);
    try {
      await saveSettings(enabled, notice, reason);
      setReason('');
      setNote({ tone: 'ok', text: 'Saved.' });
      await refresh();
    } catch (e) {
      const m = e instanceof Error ? e.message : '';
      setNote({ tone: 'danger', text: m.includes('notice_required') ? 'Write the user notice text before switching recording On.' : m.includes('reason_required') ? 'Reason is required.' : 'Not saved.' });
    } finally { setBusy(false); }
  }

  async function download(row: RecordingRow) {
    setNote(null);
    try { await downloadRecording(row); } catch { setNote({ tone: 'danger', text: 'Download failed. The file may already be deleted.' }); }
  }

  const noticeEmpty = notice.trim() === '';
  return (
    <>
      <PageHeader title="Call Recordings" description="Test feature. Recording starts only when both people have seen the notice below. Files are deleted from the server 1 hour after upload." />
      <div className="grid gap-4">
        {note && <Notice tone={note.tone}>{note.text}</Notice>}
        {!recorderConfigured && <Notice tone="danger">Recorder service address is not set (NEXT_PUBLIC_CALL_RECORDER_URL). Downloads are unavailable.</Notice>}
        <Card className="grid max-w-2xl gap-3">
          <Switch checked={enabled} onChange={setEnabled} label="Recording On" disabled={busy} />
          <Field label="Notice shown to users before recording" hint="Both Guest and Listener see exactly this text. Recording cannot be On while this is empty.">
            <Textarea rows={4} value={notice} onChange={(e) => setNotice(e.target.value)} maxLength={600} />
          </Field>
          <Field label="Reason for this change (audit log)">
            <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {enabled && noticeEmpty && <Notice tone="danger">Notice text is empty, so recording cannot be turned On.</Notice>}
          <div><Button onClick={() => void save()} disabled={busy || reason.trim() === '' || (enabled && noticeEmpty)}>Save</Button></div>
          {settings && <p className="text-xs text-ink-soft">Last saved {when(settings.updatedAt)}</p>}
        </Card>
        <Card>
          <h2 className="mb-3 text-base font-bold">Recordings</h2>
          {rows.length === 0 ? <EmptyState>No recordings yet.</EmptyState> : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr><th className="p-2">Guest</th><th className="p-2">Listener</th><th className="p-2">Call time</th><th className="p-2">Type</th><th className="p-2">Status</th><th className="p-2" /></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-t border-line">
                      <td className="p-2">{r.guest}</td><td className="p-2">{r.listener}</td>
                      <td className="p-2">{when(r.startedAt)}</td>
                      <td className="p-2"><Badge>{r.media === 'video' ? 'Video' : 'Audio'}</Badge></td>
                      <td className="p-2">{r.status}{r.status === 'uploaded' && r.deleteAfter ? ` · deletes ${when(r.deleteAfter)}` : ''}{r.error ? ` · ${r.error}` : ''}</td>
                      <td className="p-2">{r.status === 'uploaded' && <Button variant="secondary" onClick={() => void download(r)}>Download</Button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
