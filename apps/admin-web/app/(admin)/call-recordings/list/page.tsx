'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { Badge, Button, Card, EmptyState, Notice, PageHeader } from '@/src/ui/primitives';
import { downloadRecording, loadRecordings, type RecordingRow } from '@/src/lib/call-recordings';
import { BackLink } from '@/src/lib/nav';

export default function ListPage() {
  return <RequirePermission permission="settings.manage"><List /></RequirePermission>;
}

const when = (v: string | null) => (v ? new Date(v).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' }) : '—');

function List() {
  const [rows, setRows] = useState<RecordingRow[] | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const refresh = () => loadRecordings().then(setRows).catch(() => setNote('Could not load.'));
  useEffect(() => { void refresh(); }, []);

  async function download(row: RecordingRow, index: number) {
    setNote(null);
    try { await downloadRecording(row, index); } catch { setNote('Download failed. The file may already be deleted.'); }
  }

  return (
    <>
      <PageHeader title="Record list" description="Newest first. Files are deleted 1 hour after upload."
        actions={<><Button variant="secondary" onClick={() => void refresh()}>Refresh</Button> <BackLink fallback="/call-recordings" className="text-sm font-semibold text-primary-ink">← Back</BackLink></>} />
      <div className="grid max-w-2xl gap-3">
        {note && <Notice tone="danger">{note}</Notice>}
        {rows === null ? <EmptyState>Loading…</EmptyState> : rows.length === 0 ? <EmptyState>No recordings yet.</EmptyState> : rows.map(r => (
          <Card key={r.id} className="grid gap-2 !p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold">{r.guest} <span className="text-ink-soft">(Guest)</span> ↔ {r.listener} <span className="text-ink-soft">(Listener)</span></div>
              <Badge>{r.media === 'video' ? 'Video' : 'Audio'}</Badge>
            </div>
            <div className="text-sm text-ink-soft">{when(r.startedAt)} · {r.status}{r.status === 'uploaded' && r.deleteAfter ? ` · deletes ${when(r.deleteAfter)}` : ''}</div>
            {r.error && <div className="text-xs text-danger">{r.error}</div>}
            {r.status === 'uploaded' && <div className="flex flex-wrap gap-2">
              {r.files.map((file, index) => <Button key={file.key} variant="secondary" onClick={() => void download(r, index)}>{index === 0 ? 'Guest voice' : 'Listener voice'}</Button>)}
            </div>}
          </Card>
        ))}
      </div>
    </>
  );
}
