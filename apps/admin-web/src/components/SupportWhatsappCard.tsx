'use client';

import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '@/src/lib/supabase';
import { Badge, Button, Card, Field, Input, Notice, Switch } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

export function SupportWhatsappCard({ disabled }: { disabled: boolean }) {
  const [saved, setSaved] = useState<{ enabled: boolean; number: string } | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [number, setNumber] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const load = useCallback(async () => {
    const { data } = await getSupabase().rpc('admin_support_whatsapp_get');
    const d = (data ?? { enabled: false, number: '' }) as { enabled: boolean; number: string };
    setSaved(d);
    setEnabled(d.enabled);
    setNumber(d.number);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function confirm(reason: string) {
    setBusy(true);
    setError('');
    const { error: e } = await getSupabase().rpc('admin_set_support_whatsapp', { p_enabled: enabled, p_number: number, p_reason: reason });
    setBusy(false);
    if (e) { setError('Not saved. Check the number (country code, digits only).'); return; }
    setOpen(false);
    setOk('Saved. Apps show the new value the next time the home screen opens.');
    await load();
  }

  return (
    <Card className="grid content-start gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold">Support WhatsApp (app home card)</h2>
        <Badge tone={saved?.enabled ? 'ok' : 'neutral'}>{saved?.enabled ? 'Now on' : 'Now off'}</Badge>
      </div>
      {ok && <Notice tone="ok">{ok}</Notice>}
      <div className="flex items-center gap-3">
        <Switch label="WhatsApp help" checked={enabled} disabled={disabled} onChange={setEnabled} />
        <span className="text-sm font-semibold">{enabled ? 'On' : 'Off'}</span>
      </div>
      <Field label="WhatsApp number" hint="Country code + number, e.g. 8801XXXXXXXXX">
        <Input inputMode="tel" disabled={disabled} value={number} onChange={(e) => setNumber(e.target.value)} />
      </Field>
      <Button disabled={disabled} onClick={() => setOpen(true)}>Save WhatsApp</Button>
      <ReasonDialog
        reasons={['Number changed', 'Turned on', 'Turned off']}
        open={open}
        title="Confirm WhatsApp change"
        summary={<p>WhatsApp <strong>{enabled ? 'On' : 'Off'}</strong> · {number || '—'}</p>}
        busy={busy}
        error={error}
        onConfirm={(r) => void confirm(r)}
        onClose={() => { setOpen(false); setError(''); }}
      />
    </Card>
  );
}
