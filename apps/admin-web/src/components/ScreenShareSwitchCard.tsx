'use client';

import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '@/src/lib/supabase';
import { Badge, Card, Notice, Switch } from '@/src/ui/primitives';

/** Maintenance page: turn support screen share on or off for everyone. Admin audio calls are not affected. */
export function ScreenShareSwitchCard({ disabled }: { disabled?: boolean }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await getSupabase().rpc('admin_screen_share_enabled', { p_enabled: null });
    if (error) { setNote({ tone: 'danger', text: 'Could not load the screen share switch.' }); return; }
    setOn(Boolean(data));
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function change(next: boolean) {
    setBusy(true); setNote(null);
    const { data, error } = await getSupabase().rpc('admin_screen_share_enabled', { p_enabled: next });
    setBusy(false);
    if (error) { setNote({ tone: 'danger', text: 'Not saved.' }); return; }
    setOn(Boolean(data));
    setNote({ tone: 'ok', text: next ? 'Screen share is ON.' : 'Screen share is OFF. Admin audio calls still work.' });
  }

  return (
    <Card className="grid content-start gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold">Screen share</h2>
        {on !== null && <Badge tone={on ? 'ok' : 'danger'}>{on ? 'Now on' : 'Now off'}</Badge>}
      </div>
      <p className="text-sm text-ink-soft">
        OFF: the Screen share button on the user page is hidden and new screen share requests are refused.
        Apps then check for admin requests every 15 seconds instead of every 3 seconds, so an admin audio call can ring a few seconds later.
        Admin audio call and everything about money stay the same.
      </p>
      <div className="flex items-center gap-3">
        <Switch label="Screen share" checked={on === true} disabled={disabled || busy || on === null} onChange={(v) => void change(v)} />
        <span className="text-sm font-semibold">{on === null ? '…' : on ? 'On' : 'Off'}</span>
      </div>
      {note && <Notice tone={note.tone}>{note.text}</Notice>}
    </Card>
  );
}
