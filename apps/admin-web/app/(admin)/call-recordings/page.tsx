'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { Badge, Button, Card, EmptyState, Input, Notice, PageHeader, Switch, Textarea } from '@/src/ui/primitives';
import { downloadRecording, loadRecordings, loadSettings, recorderConfigured, saveSettings, searchRecordingUsers, type RecordingMediaFilter, type RecordingRow, type RecordingSettings } from '@/src/lib/call-recordings';

export default function CallRecordingsPage() {
  return <RequirePermission permission="settings.manage"><CallRecordings /></RequirePermission>;
}

const when = (v: string | null) => (v ? new Date(v).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' }) : '—');

function CallRecordings() {
  const [settings, setSettings] = useState<RecordingSettings | null>(null);
  const [mediaFilter, setMediaFilter] = useState<RecordingMediaFilter>('both');
  const [enabled, setEnabled] = useState(false);
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<Awaited<ReturnType<typeof searchRecordingUsers>>>([]);
  const [rows, setRows] = useState<RecordingRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const s = await loadSettings();
      setSettings(s); setEnabled(s.enabled); setSelected(s.selectedUsers); setMediaFilter(s.mediaFilter ?? 'both'); setNotice(s.notice ?? '');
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
      await saveSettings(enabled, selected, mediaFilter, notice);
      setNote({ tone: 'ok', text: 'Saved.' });
      await refresh();
    } catch (e) {
      const m = e instanceof Error ? e.message : '';
      setNote({ tone: 'danger', text: m.includes('notice text') ? 'Write the notice text before turning recording On.' : m.includes('at least one user') ? 'Select at least one user.' : 'Not saved. ' + m.slice(0, 120) });
    } finally { setBusy(false); }
  }

  async function download(row: RecordingRow, index: number) {
    setNote(null);
    try { await downloadRecording(row, index); } catch { setNote({ tone: 'danger', text: 'Download failed. The file may already be deleted.' }); }
  }

  return (
    <>
      <PageHeader title="Call Recordings" description="Test setup for selected users on instant calls. Files are deleted from the server 1 hour after upload." />
      <div className="grid gap-4">
        {note && <Notice tone={note.tone}>{note.text}</Notice>}
        {!recorderConfigured && <Notice tone="danger">Recorder service address is not set (NEXT_PUBLIC_CALL_RECORDER_URL). Downloads are unavailable.</Notice>}
        <Card className="grid max-w-2xl gap-3">
          <Switch checked={enabled} onChange={setEnabled} label="Recording On" disabled={busy} />
          <label className="grid gap-1 text-sm font-semibold">
            Call type to record
            <select className="rounded-xl border border-line bg-surface p-2" value={mediaFilter}
              onChange={event => setMediaFilter(event.target.value as RecordingMediaFilter)} disabled={busy}>
              <option value="both">Audio and video calls</option>
              <option value="audio">Audio calls only</option>
              <option value="video">Video calls only</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Notice shown to both people during a recorded call
            <Textarea rows={4} maxLength={600} value={notice} onChange={event => setNotice(event.target.value)} disabled={busy} />
            <span className="text-xs font-normal text-ink-soft">Both Guest and Listener see exactly this text. Recording cannot be On while this is empty.</span>
          </label>
          <form className="flex gap-2" onSubmit={async event => {
            event.preventDefault();
            try { setMatches(await searchRecordingUsers(query.trim())); }
            catch { setNote({ tone: 'danger', text: 'Could not load users.' }); }
          }}>
            <Input aria-label="User name or ID" placeholder="User name or ID" value={query} onChange={event => setQuery(event.target.value)} required />
            <Button type="submit">Find user</Button>
          </form>
          {matches.map(user => <label key={user.id} className="flex items-center gap-2">
            <input type="checkbox" checked={selected.includes(user.id)} onChange={event => {
              const checked = event.target.checked;
              setSelected(ids => checked ? [...ids, user.id] : ids.filter(id => id !== user.id));
            }} />
            {user.nickname} · {user.role === 'a' ? 'Guest' : 'Listener'}
          </label>)}
          {selected.map(id => <div key={id} className="flex flex-wrap items-center gap-2 text-sm">
            <span>{matches.find(user => user.id === id)?.nickname || id}</span>
            <Button type="button" variant="secondary" onClick={() => setSelected(ids => ids.filter(value => value !== id))}>Remove</Button>
          </div>)}
          <div><Button onClick={() => void save()} disabled={busy || (enabled && (selected.length === 0 || notice.trim() === ''))}>Save</Button></div>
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
                      <td className="p-2">{r.status === 'uploaded' && r.files.map((file, index) => <Button key={file.key} variant="secondary" onClick={() => void download(r, index)}>{index === 0 ? 'Guest' : 'Listener'} download</Button>)}</td>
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
