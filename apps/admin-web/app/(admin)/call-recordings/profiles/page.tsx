'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { Badge, Button, Card, EmptyState, Input, Notice, PageHeader, Switch } from '@/src/ui/primitives';
import { findProfiles, loadSettings, saveSettings, type RecordingProfile, type RecordingSettings } from '@/src/lib/call-recordings';
import { BackLink } from '@/src/lib/nav';

export default function ProfilesPage() {
  return <RequirePermission permission="settings.manage"><Profiles /></RequirePermission>;
}

function Avatar({ p }: { p: RecordingProfile }) {
  return p.avatar
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={p.avatar} alt="" className="h-11 w-11 rounded-full object-cover" />
    : <span className="grid h-11 w-11 place-items-center rounded-full bg-primary/20 text-base font-bold">{(p.nickname || '?').slice(0, 1)}</span>;
}

function ProfileCard({ p, action }: { p: RecordingProfile; action: React.ReactNode }) {
  return (
    <Card className="flex items-center gap-3 !p-3">
      <Avatar p={p} />
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">{p.nickname || '—'}</div>
        <Badge>{p.role === 'a' ? 'Guest' : 'Listener'}</Badge>
      </div>
      {action}
    </Card>
  );
}

function Profiles() {
  const [settings, setSettings] = useState<RecordingSettings | null>(null);
  const [chosen, setChosen] = useState<RecordingProfile[]>([]);
  const [allGuests, setAllGuests] = useState(false);
  const [allListeners, setAllListeners] = useState(false);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<'' | 'a' | 'b'>('');
  const [matches, setMatches] = useState<RecordingProfile[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  useEffect(() => {
    loadSettings().then(s => { setSettings(s); setChosen(s.selectedProfiles); setAllGuests(s.allGuests); setAllListeners(s.allListeners); })
      .catch(() => setNote({ tone: 'danger', text: 'Could not load.' }));
  }, []);

  const isChosen = (id: string) => chosen.some(p => p.id === id);
  const add = (list: RecordingProfile[]) => setChosen(cur => [...cur, ...list.filter(p => !cur.some(c => c.id === p.id))]);
  const remove = (id: string) => setChosen(cur => cur.filter(p => p.id !== id));

  async function search() {
    setNote(null);
    try { setMatches(await findProfiles(query, role)); } catch { setNote({ tone: 'danger', text: 'Could not load profiles.' }); }
  }

  async function save() {
    if (!settings || busy) return;
    setBusy(true); setNote(null);
    try {
      await saveSettings({ ...settings, selectedUsers: chosen.map(p => p.id), allGuests, allListeners });
      setNote({ tone: 'ok', text: 'Saved. A running session of these people starts recording within seconds.' });
    } catch (e) {
      const m = e instanceof Error ? e.message : '';
      setNote({ tone: 'danger', text: m.includes('at least one user') ? 'Recording is On, so choose at least one person (or All).' : 'Not saved. ' + m.slice(0, 120) });
    } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title="Selected profiles" description="Choose whose sessions are recorded."
        actions={<BackLink fallback="/call-recordings" className="text-sm font-semibold text-primary-ink">← Back</BackLink>} />
      <div className="grid max-w-2xl gap-4">
        {note && <Notice tone={note.tone}>{note.text}</Notice>}
        <Card className="grid gap-3">
          <h2 className="text-base font-bold">Quick select</h2>
          <Switch checked={allGuests} onChange={setAllGuests} label="All Guests" disabled={busy} />
          <Switch checked={allListeners} onChange={setAllListeners} label="All Listeners" disabled={busy} />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => { setAllGuests(true); setAllListeners(true); }}>Select everyone</Button>
            <Button variant="secondary" onClick={() => { setAllGuests(false); setAllListeners(false); setChosen([]); }}>Clear all</Button>
          </div>
          <p className="text-xs text-ink-soft">Every session has one Guest and one Listener, so All Guests or All Listeners alone already records every session. Use them for a full test; choose individual people for a small one.</p>
        </Card>
        <Card className="grid gap-3">
          <h2 className="text-base font-bold">Find profiles</h2>
          <form className="flex gap-2" onSubmit={event => { event.preventDefault(); void search(); }}>
            <Input aria-label="Name" placeholder="Name (leave empty to list)" value={query} onChange={event => setQuery(event.target.value)} />
            <Button type="submit">Find</Button>
          </form>
          <div className="flex gap-2">
            {([['', 'All'], ['a', 'Guests'], ['b', 'Listeners']] as const).map(([value, label]) => (
              <Button key={label} variant={role === value ? 'primary' : 'secondary'} onClick={() => setRole(value)}>{label}</Button>
            ))}
          </div>
          {matches.length > 0 && <Button variant="secondary" onClick={() => add(matches)}>Select all {matches.length} shown</Button>}
          <div className="grid gap-2">
            {matches.map(p => <ProfileCard key={p.id} p={p} action={isChosen(p.id)
              ? <Button variant="secondary" onClick={() => remove(p.id)}>Remove</Button>
              : <Button onClick={() => add([p])}>Add</Button>} />)}
          </div>
        </Card>
        <div className="grid gap-2">
          <h2 className="text-base font-bold">Chosen ({chosen.length})</h2>
          {chosen.length === 0 ? <EmptyState>No one chosen.</EmptyState>
            : chosen.map(p => <ProfileCard key={p.id} p={p} action={<Button variant="secondary" onClick={() => remove(p.id)}>Remove</Button>} />)}
        </div>
        <div><Button onClick={() => void save()} disabled={busy || !settings}>Save</Button></div>
      </div>
    </>
  );
}
