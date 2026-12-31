'use client';

import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '@/src/lib/supabase';
import { Badge, Button, Card, Field, Input, Notice, Switch } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

interface Cfg { callAudioOn: boolean; callVideoOn: boolean; giftOn: boolean; packs: number[]; giftsSold30d: number; giftRevenue30dPaisa: number }

/** App chat: three switches (audio call icon, video call icon, SMS gift). Start OFF. */
export function ChatGiftCard({ disabled }: { disabled: boolean }) {
  const [saved, setSaved] = useState<Cfg | null>(null);
  const [audio, setAudio] = useState(false);
  const [video, setVideo] = useState(false);
  const [gift, setGift] = useState(false);
  const [packs, setPacks] = useState('20, 50, 100');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const load = useCallback(async () => {
    const { data } = await getSupabase().rpc('admin_chat_gift_get');
    const d = data as Cfg | null;
    if (!d) return;
    setSaved(d); setAudio(d.callAudioOn); setVideo(d.callVideoOn); setGift(d.giftOn); setPacks(d.packs.join(', '));
  }, []);
  useEffect(() => { void load(); }, [load]);

  const parsed = packs.split(',').map((x) => Number(x.trim())).filter((x) => Number.isInteger(x) && x > 0);

  async function confirm(reason: string) {
    setBusy(true); setError('');
    const { error: e } = await getSupabase().rpc('admin_chat_gift_set', { p_audio: audio, p_video: video, p_gift: gift, p_packs: parsed, p_reason: reason });
    setBusy(false);
    if (e) { setError('Not saved. Packs must be 1-6 whole numbers (1 to 1000).'); return; }
    setOpen(false); setOk('Saved. Apps show it the next time a chat opens.'); await load();
  }

  const row = (label: string, hint: string, v: boolean, set: (x: boolean) => void) => (
    <div className="flex min-h-16 items-center justify-between gap-4 rounded-2xl border border-line bg-surface-soft px-4 py-3">
      <div className="grid gap-0.5">
        <span className="text-base font-bold">{label}</span>
        <span className="text-xs text-ink-soft">{hint} · {v ? 'On' : 'Off'}</span>
      </div>
      <div className="scale-125 pr-1"><Switch label={label} checked={v} disabled={disabled} onChange={set} /></div>
    </div>
  );
  return (
    <Card className="mx-auto grid w-full max-w-md content-start gap-4 rounded-3xl p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Chat session ar SMS gift</h2>
        <Badge tone={saved && (saved.callAudioOn || saved.callVideoOn || saved.giftOn) ? 'ok' : 'neutral'}>{saved && (saved.callAudioOn || saved.callVideoOn || saved.giftOn) ? 'Some on' : 'All off'}</Badge>
      </div>
      {ok && <Notice tone="ok">{ok}</Notice>}
      {row('Audio session icon', 'Guest chat-e 📞', audio, setAudio)}
      {row('Video session icon', 'Guest chat-e 🎥', video, setVideo)}
      {row('SMS gift', 'Guest chat-e 🎁', gift, setGift)}
      <Field label="Gift packs (SMS)" hint="Comma diye, jemon 20, 50, 100. Dam = Guest chat price. Sob taka platform-er.">
        <Input className="h-12 text-base" disabled={disabled} value={packs} onChange={(e) => setPacks(e.target.value)} />
      </Field>
      {saved && <p className="text-sm text-ink-soft">Last 30 din: {saved.giftsSold30d} SMS · ৳{(saved.giftRevenue30dPaisa / 100).toFixed(0)}</p>}
      <Button className="h-12 w-full text-base" disabled={disabled || parsed.length === 0} onClick={() => setOpen(true)}>Save</Button>
      <ReasonDialog reasons={['Turned on', 'Turned off', 'Packs changed']} open={open} title="Confirm chat session/gift change"
        summary={<p>Audio <strong>{audio ? 'On' : 'Off'}</strong> · Video <strong>{video ? 'On' : 'Off'}</strong> · Gift <strong>{gift ? 'On' : 'Off'}</strong> · {parsed.join(', ')}</p>}
        busy={busy} error={error} onConfirm={(r) => void confirm(r)} onClose={() => { setOpen(false); setError(''); }} />
    </Card>
  );
}
