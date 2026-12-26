'use client';

import { useEffect, useState } from 'react';
import { Button, Card, Field, Notice, Textarea } from '@/src/ui/primitives';
import { getSupabase } from '@/src/lib/supabase';
import { useLiveMonitoring } from '@/src/lib/live-monitoring';

type Group = 'a' | 'b' | 'all';
const NAME: Record<Group, string> = { a: 'Live Guest', b: 'Live Listener', all: 'Live সবাই' };

export function LiveMessageCard() {
  const { data } = useLiveMonitoring(true);
  const [group, setGroup] = useState<Group>('a');
  const [body, setBody] = useState('');
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const users = data?.users ?? [];
  const shown = (g: Group) => data ? users.filter(u => g === 'all' || u.role === g).length : '—';
  useEffect(() => { setCount(null); }, [group]);

  async function review() {
    setBusy(true); setNote(null); setCount(null);
    const { data: n, error } = await getSupabase().rpc('admin_live_message_checked', { p_group: group, p_id: null, p_body: null, p_expected: null });
    setBusy(false);
    if (error) setNote({ tone: 'danger', text: error.message }); else setCount(n as number);
  }
  async function send() {
    if (count === null) return;
    setBusy(true); setNote(null);
    const { data: n, error } = await getSupabase().rpc('admin_live_message_checked', {
      p_group: group, p_id: crypto.randomUUID(), p_body: body.trim(), p_expected: count ?? 0,
    });
    setBusy(false);
    if (error) { setNote({ tone: 'danger', text: error.message === 'No live users' ? 'এখন কেউ live নেই।' : error.message }); setCount(null); return; }
    setNote({ tone: 'ok', text: `${n as number} জন ke pathano hoyeche` });
    setBody(''); setCount(null);
  }

  return <Card className="grid content-start gap-4">
    <div className="grid grid-cols-3 gap-2">
      {(['a', 'b', 'all'] as Group[]).map(g => (
        <button key={g} type="button" onClick={() => setGroup(g)} aria-pressed={group === g}
          className={`rounded-2xl border p-3 text-center ${group === g ? 'border-brand bg-surface-2 font-bold' : 'border-line'}`}>
          <div className="text-sm">{NAME[g]}</div>
          <div className="text-2xl font-bold tabular-nums">{shown(g)}</div>
        </button>
      ))}
    </div>
    <Field label={`Message (${body.trim().length}/1000)`}>
      <Textarea rows={6} maxLength={1000} value={body} onChange={e => { setBody(e.target.value); setCount(null); }} placeholder="মেসেজ লিখুন" />
    </Field>
    {count === null
      ? <Button disabled={busy || !body.trim()} onClick={() => void review()}>Review</Button>
      : <div className="grid gap-3">
          <Notice tone="danger">এখন {count} জন {NAME[group]} আছে। Send দিলে যারা ঐ মুহূর্তে live, তাদের কাছে যাবে। পাঠালে ফেরানো যায় না।</Notice>
          <div className="flex gap-2">
            <Button disabled={busy} onClick={() => void send()}>Confirm and send</Button>
            <Button variant="secondary" disabled={busy} onClick={() => setCount(null)}>Cancel</Button>
          </div>
        </div>}
    {note && <Notice tone={note.tone}>{note.text}</Notice>}
  </Card>;
}
