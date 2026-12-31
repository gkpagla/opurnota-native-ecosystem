'use client';

import { useState } from 'react';
import { getSupabase } from '../lib/supabase';
import { Button } from '../ui/primitives';

type Row = { id: string; call_key: string; body: string; created_at: string; sender_name: string; recipient_name: string };

/** Video session chat history of one user (support.manage). Users cannot see it after the call. */
export function CallChatHistory({ userId }: { userId: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    const { data } = await getSupabase().rpc('admin_call_chat_history', { p_user: userId, p_before: null });
    setRows((data as Row[] | null) ?? []); setBusy(false);
  }
  return (
    <div className="grid gap-2 rounded-xl border border-line p-3">
      <h3 className="text-sm font-bold">Video session chat history (ভিডিও সেশনের চ্যাট)</h3>
      {rows === null ? <Button type="button" disabled={busy} onClick={() => void load()}>Show</Button> : null}
      {rows?.length === 0 ? <p className="text-xs text-ink-soft">No chats.</p> : null}
      {rows?.map((m) => (
        <div key={m.id} className="text-sm">
          <p className="text-xs text-ink-soft">{m.sender_name} → {m.recipient_name} · {new Date(m.created_at).toLocaleString()} · {m.call_key}</p>
          <p>{m.body}</p>
        </div>
      ))}
    </div>
  );
}
