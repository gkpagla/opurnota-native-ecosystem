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

  return (
    <Card className="grid content-start gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold">Chat call icons and SMS gift</h2>
        <Badge tone={saved && (saved.callAudioOn || saved.callVideoOn || saved.giftOn) ? 'ok' : 'neutral'}>{saved && (saved.callAudioOn || saved.callVideoOn || saved.giftOn) ? 'Some on' : 'All off'}</Badge>
      </div>
      {ok && <Notice tone="ok">{ok}</Notice>}
      <div className="flex items-center gap-3"><Switch label="Audio call icon" checked={audio} disabled={disabled} onChange={setAudio} /><span className="text-sm font-semibold">Audio call icon in chat: {audio ? 'On' : 'Off'}</span></div>
      <div className="flex items-center gap-3"><Switch label="Video call icon" checked={video} disabled={disabled} onChange={setVideo} /><span className="text-sm font-semibold">Video call icon in chat: {video ? 'On' : 'Off'}</span></div>
      <div className="flex items-center gap-3"><Switch label="SMS gift" checked={gift} disabled={disabled} onChange={setGift} /><span className="text-sm font-semibold">SMS gift button: {gift ? 'On' : 'Off'}</span></div>
      <Field label="Gift packs (SMS count)" hint="Comma separated, e.g. 20, 50, 100. Price per SMS = the Guest chat price above. All money goes to the platform.">
        <Input disabled={disabled} value={packs} onChange={(e) => setPacks(e.target.value)} />
      </Field>
      {saved && <p className="text-sm text-ink-soft">Last 30 days: {saved.giftsSold30d} SMS gifted · ৳{(saved.giftRevenue30dPaisa / 100).toFixed(0)}</p>}
      <Button disabled={disabled || parsed.length === 0} onClick={() => setOpen(true)}>Save</Button>
      <ReasonDialog reasons={['Turned on', 'Turned off', 'Packs changed']} open={open} title="Confirm chat call/gift change"
        summary={<p>Audio <strong>{audio ? 'On' : 'Off'}</strong> · Video <strong>{video ? 'On' : 'Off'}</strong> · Gift <strong>{gift ? 'On' : 'Off'}</strong> · {parsed.join(', ')}</p>}
        busy={busy} error={error} onConfirm={(r) => void confirm(r)} onClose={() => { setOpen(false); setError(''); }} />
    </Card>
  );
}
