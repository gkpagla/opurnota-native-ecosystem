'use client';

import { useState } from 'react';
import { Button, Card, Field, Notice, Select, Textarea } from '@/src/ui/primitives';
import { getSupabase } from '@/src/lib/supabase';
import { attachError, useAttachment } from './AttachPicker';
import { SentSeenList } from './SentSeenList';

// profiles.role: 'a' = Guest, 'b' = Listener.
type Group = 'a' | 'b';
const NAME: Record<Group, string> = { a: 'All Guests', b: 'All Listeners' };

export function InboxMessageCard() {
  const [group, setGroup] = useState<Group>('a');
  const [body, setBody] = useState('');
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const attach = useAttachment();
  const [sentCount, setSentCount] = useState(0);

  async function review() {
    setBusy(true); setNote(null); setCount(null);
    const { data, error } = await getSupabase().rpc('admin_group_message_checked', { p_group: group, p_id: null, p_body: null, p_expected: null });
    setBusy(false);
    if (error) setNote({ tone: 'danger', text: error.message });
    else setCount(data as number);
  }
  async function send() {
    if (count === null) return;
    setBusy(true); setNote(null);
    let media = null;
    try { media = await attach.upload(); } catch (e) { setBusy(false); setNote({ tone: 'danger', text: attachError(e) }); return; }
    const { data, error } = await getSupabase().rpc('admin_group_message_checked', {
      p_group: group, p_id: crypto.randomUUID(), p_body: body.trim(), p_expected: count,
      ...(media ? { p_media_kind: media.kind, p_media_key: media.key, p_media_thumb: media.thumb, p_media_w: media.w, p_media_h: media.h } : {}),
    });
    setBusy(false);
    if (error) { setNote({ tone: 'danger', text: error.message }); setCount(null); return; }
    setNote({ tone: 'ok', text: `Sent to ${data as number} inboxes.` });
    setBody(''); setCount(null); attach.clear(); setSentCount(n => n + 1);
  }

  return <><Card className="grid content-start gap-4">
    <h2 className="text-lg font-bold">ইনবক্স মেসেজ</h2>
    <p className="text-sm text-ink-soft">সব Guest বা সব Listener-এর ইনবক্সে একটি টেক্সট। Blocked/suspended বাদ। পাঠালে ফেরানো যায় না.</p>
      <Field label="Recipient">
        <Select value={group} onChange={e => { setGroup(e.target.value as Group); setCount(null); }}>
          <option value="a">{NAME.a}</option><option value="b">{NAME.b}</option>
        </Select>
      </Field>
      <Field label="Message">
        <Textarea rows={6} value={body} onChange={e => { setBody(e.target.value); setCount(null); }} placeholder="Write a message" />
      </Field>
      {attach.picker(busy)}
      {count === null
        ? <Button disabled={busy || (!body.trim() && !attach.file)} onClick={() => void review()}>Review</Button>
        : <div className="grid gap-3">
            <Notice tone="danger">This will go to {count} {group === 'a' ? 'Guests' : 'Listeners'}. It cannot be undone.</Notice>
            <div className="flex gap-2">
              <Button disabled={busy || count < 1} onClick={() => void send()}>Confirm and send</Button>
              <Button variant="secondary" disabled={busy} onClick={() => setCount(null)}>Cancel</Button>
            </div>
          </div>}
      {note && <Notice tone={note.tone}>{note.text}</Notice>}
  </Card>
    <SentSeenList live={false} refreshKey={sentCount} /></>;
}
