'use client';

import { getSupabase } from '@/src/lib/supabase';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { Button, Card, Notice, PageHeader, Switch, Textarea } from '@/src/ui/primitives';
import { loadRecordings, loadSettings, recorderConfigured, saveSettings, type RecordingMediaFilter, type RecordingSettings } from '@/src/lib/call-recordings';

export default function CallRecordingsPage() {
  return <RequirePermission permission="settings.manage"><Hub /></RequirePermission>;
}

function Hub() {
  const [settings, setSettings] = useState<RecordingSettings | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [mediaFilter, setMediaFilter] = useState<RecordingMediaFilter>('both');
  const [notice, setNotice] = useState('');
  const [hours, setHours] = useState('');
  const [savingHours, setSavingHours] = useState(false);
  const validHours = /^\d+$/.test(hours) && Number(hours) >= 1 && Number(hours) <= 2147483647;

  async function saveHours() {
    if (!validHours || savingHours) return;
    setSavingHours(true);
    try {
      const { error } = await getSupabase().rpc('admin_recording_retention', { p_hours: Number(hours) });
      if (error) throw new Error(error.message);
      setNote({ tone: 'ok', text: 'Retention saved for future uploads.' });
    } catch (error) {
      setNote({ tone: 'danger', text: error instanceof Error ? error.message : 'Could not save retention.' });
    } finally { setSavingHours(false); }
  }
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const s = await loadSettings();
      setSettings(s); setEnabled(s.enabled); setMediaFilter(s.mediaFilter ?? 'both'); setNotice(s.notice ?? '');
      const retention = await getSupabase().rpc('admin_recording_retention');
      if (retention.error) throw new Error(retention.error.message);
      setHours(String(retention.data));
      setCount((await loadRecordings()).length);
    } catch { setNote({ tone: 'danger', text: 'Could not load. The recording database update may not be applied yet.' }); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  async function save() {
    if (!settings || busy) return;
    setBusy(true); setNote(null);
    try {
      await saveSettings({ ...settings, enabled, mediaFilter, notice });
      setNote({ tone: 'ok', text: 'Saved.' });
      await refresh();
    } catch (e) {
      const m = e instanceof Error ? e.message : '';
      setNote({ tone: 'danger', text: m.includes('must say record') ? 'The notice must include the word "রেকর্ড" or "record".' : m.includes('notice text') ? 'Write the notice text before turning recording On.' : m.includes('at least one user') ? 'Choose who to record first (Selected profiles).' : 'Not saved. ' + m.slice(0, 120) });
    } finally { setBusy(false); }
  }

  const scope = !settings ? '…' : settings.allGuests && settings.allListeners ? 'Everyone'
    : [settings.allGuests && 'All Guests', settings.allListeners && 'All Listeners', settings.selectedProfiles.length > 0 && `${settings.selectedProfiles.length} chosen`].filter(Boolean).join(' · ') || 'Nobody yet';

  return (
    <>
      <PageHeader title="Call Recordings" description="Manage recording settings for instant calls." />
      <div className="grid max-w-2xl gap-4">
        {note && <Notice tone={note.tone}>{note.text}</Notice>}
        {!recorderConfigured && <Notice tone="danger">Recorder service address is not set (NEXT_PUBLIC_CALL_RECORDER_URL). Downloads are unavailable.</Notice>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Link href="/call-recordings/profiles" className="block"><Card className="grid gap-1 transition hover:opacity-90">
            <span className="text-xs font-semibold uppercase text-ink-soft">Selected profiles</span>
            <span className="text-lg font-bold">{scope}</span>
            <span className="text-sm text-primary-ink">Choose who is recorded →</span>
          </Card></Link>
          <Link href="/call-recordings/list" className="block"><Card className="grid gap-1 transition hover:opacity-90">
            <span className="text-xs font-semibold uppercase text-ink-soft">Record list</span>
            <span className="text-lg font-bold">{count === null ? '…' : `${count} recordings`}</span>
            <span className="text-sm text-primary-ink">Open list and download →</span>
          </Card></Link>
        </div>
        <Card className="grid gap-3">
          <label className="grid gap-1 text-sm font-semibold">
            Keep new uploads for (hours)
            <input type="number" min="1" step="1" value={hours} disabled={savingHours}
              className="rounded-xl border border-line bg-surface p-2"
              onChange={event => setHours(event.target.value)} />
          </label>
          <div><Button disabled={!settings || !validHours || savingHours} onClick={() => void saveHours()}>Save retention</Button></div>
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
            <span className="text-xs font-normal text-ink-soft">Shown once on the call screen of both people for the whole recording. It must say that the call is recorded: include the word "রেকর্ড" or "record" (Save and recording stay blocked otherwise). If you add someone during a running call, recording starts in that call after both people see the label.</span>
          </label>
          <div><Button onClick={() => void save()} disabled={busy || !settings || (enabled && !/রেকর্ড|record/i.test(notice))}>Save</Button></div>
          {settings && <p className="text-xs text-ink-soft">Last saved {new Date(settings.updatedAt).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })}</p>}
        </Card>
      </div>
    </>
  );
}
