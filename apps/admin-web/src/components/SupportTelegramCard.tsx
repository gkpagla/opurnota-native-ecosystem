'use client';

import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '@/src/lib/supabase';
import { Badge, Button, Card, Field, Input, Notice, Switch } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

export function SupportTelegramCard({ disabled }: { disabled: boolean }) {
  const [saved, setSaved] = useState<{ enabled: boolean; url: string } | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [number, setNumber] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const load = useCallback(async () => {
    const { data } = await getSupabase().rpc('admin_support_telegram_get');
    const d = (data ?? { enabled: false, url: '' }) as { enabled: boolean; url: string };
    setSaved(d);
    setEnabled(d.enabled);
    setNumber(d.url);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function confirm(reason: string) {
    setBusy(true);
    setError('');
    const { error: e } = await getSupabase().rpc('admin_set_support_telegram', { p_enabled: enabled, p_url: number, p_reason: reason });
    setBusy(false);
    if (e) { setError('Not saved. Check the link (https://t.me/...).'); return; }
    setOpen(false);
    setOk('Saved. Apps show the new value the next time the home screen opens.');
    await load();
  }

  return (
    <Card className="grid content-start gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold">Support Telegram (app home card)</h2>
        <Badge tone={saved?.enabled ? 'ok' : 'neutral'}>{saved?.enabled ? 'Now on' : 'Now off'}</Badge>
      </div>
      {ok && <Notice tone="ok">{ok}</Notice>}
      <div className="flex items-center gap-3">
        <Switch label="Telegram help" checked={enabled} disabled={disabled} onChange={setEnabled} />
        <span className="text-sm font-semibold">{enabled ? 'On' : 'Off'}</span>
      </div>
      <Field label="Telegram link" hint="https://t.me/username or @username">
        <Input inputMode="url" disabled={disabled} value={number} onChange={(e) => setNumber(e.target.value)} />
      </Field>
      <Button disabled={disabled} onClick={() => setOpen(true)}>Save Telegram</Button>
      <ReasonDialog
        reasons={['Link changed', 'Turned on', 'Turned off']}
        open={open}
        title="Confirm Telegram change"
        summary={<p>Telegram <strong>{enabled ? 'On' : 'Off'}</strong> · {number || '—'}</p>}
        busy={busy}
        error={error}
        onConfirm={(r) => void confirm(r)}
        onClose={() => { setOpen(false); setError(''); }}
      />
    </Card>
  );
}
