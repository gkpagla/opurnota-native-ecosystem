'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { Badge, Button, Card, EmptyState, Notice, PageHeader, Switch } from '@/src/ui/primitives';
import { downloadRecording, loadRecordings, loadSettings, recorderConfigured, saveSettings, type RecordingRow, type RecordingSettings } from '@/src/lib/call-recordings';

export default function CallRecordingsPage() {
  return <RequirePermission permission="settings.manage"><CallRecordings /></RequirePermission>;
}

const when = (v: string | null) => (v ? new Date(v).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' }) : '—');

function CallRecordings() {
  const [settings, setSettings] = useState<RecordingSettings | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [rows, setRows] = useState<RecordingRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const s = await loadSettings();
      setSettings(s); setEnabled(s.enabled);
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
      await saveSettings(enabled);
      setNote({ tone: 'ok', text: 'Saved.' });
      await refresh();
    } catch {
      setNote({ tone: 'danger', text: 'Not saved.' });
    } finally { setBusy(false); }
  }

  async function download(row: RecordingRow) {
    setNote(null);
    try { await downloadRecording(row); } catch { setNote({ tone: 'danger', text: 'Download failed. The file may already be deleted.' }); }
  }

  return (
    <>
      <PageHeader title="Call Recordings" description="Test setup. Call capture is pending. Files are deleted from the server 1 hour after upload." />
      <div className="grid gap-4">
        {note && <Notice tone={note.tone}>{note.text}</Notice>}
        {!recorderConfigured && <Notice tone="danger">Recorder service address is not set (NEXT_PUBLIC_CALL_RECORDER_URL). Downloads are unavailable.</Notice>}
        <Card className="grid max-w-2xl gap-3">
          <Switch checked={enabled} onChange={setEnabled} label="Recording On" disabled={busy} />
          <div><Button onClick={() => void save()} disabled={busy}>Save</Button></div>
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
