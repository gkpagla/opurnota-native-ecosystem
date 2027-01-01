'use client';

import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '../lib/supabase';
import { dhakaTime } from '../lib/format';
import { Button, Card } from '../ui/primitives';
import { useKeptState } from '../lib/nav';

type Sent = { id: string; audience: string; sent_at: string; recipients: number; seen: number; body: string | null; media: 'image' | 'video' | null };
type Person = { name: string; role: string; at?: string | null };
type Detail = { seen_total: number; not_seen_total: number; seen: Person[]; not_seen: Person[] };
const WHO: Record<string, string> = { a: 'সব Guest', b: 'সব Listener', live_a: 'Live Guest', live_b: 'Live Listener', live_all: 'Live সবাই' };

/**
 * Last messages sent from the Inbox / Live box with how many people have seen them. Loads once (and on the refresh button):
 * no polling. Tap a row to see who has and who has not seen it.
 */
export function SentSeenList({ live, refreshKey }: { live: boolean; refreshKey: number }) {
  const [rows, setRows] = useState<Sent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useKeptState<string | null>('open', null);
  const [detail, setDetail] = useState<Detail | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await getSupabase().rpc('admin_group_message_history', { p_live: live });
    if (error) { setFailed(true); return; }
    setRows((data ?? []) as Sent[]);
  }, [live]);
  useEffect(() => { void load(); }, [load, refreshKey]);

  async function toggle(id: string) {
    if (open === id) { setOpen(null); return; }
    setOpen(id); setDetail(null);
    const { data, error } = await getSupabase().rpc('admin_group_message_seen', { p_id: id });
    if (!error) setDetail(data as Detail);
  }

  if (failed) return <Card className="grid gap-2"><p className="text-sm text-ink-soft">পাঠানো মেসেজের তালিকা লোড হয়নি।</p><Button variant="secondary" onClick={() => void load()}>আবার চেষ্টা করুন</Button></Card>;
  if (!rows) return null;
  return (
    <Card className="mt-4 grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold">সর্বশেষ পাঠানো মেসেজ</h3>
        <Button variant="secondary" onClick={() => void load()}>রিফ্রেশ</Button>
      </div>
      {rows.length === 0 && <p className="text-sm text-ink-soft">এখনও কিছু পাঠানো হয়নি।</p>}
      {rows.map(r => (
        <div key={r.id} className="rounded-xl border border-line bg-surface-2">
          <button type="button" className="grid w-full gap-0.5 p-3 text-left" onClick={() => void toggle(r.id)}>
            <span className="text-xs text-ink-soft">{WHO[r.audience] ?? r.audience} · {dhakaTime(r.sent_at)}</span>
            <span className="line-clamp-2 break-words text-sm">{r.body ?? (r.media === 'video' ? '🎬 ভিডিও' : '📷 ছবি')}</span>
            <span className="text-sm font-semibold">দেখেছেন {r.seen.toLocaleString('bn-BD')} / {r.recipients.toLocaleString('bn-BD')} জন</span>
          </button>
          {open === r.id && (
            <div className="grid gap-2 border-t border-line p-3 text-sm">
              {!detail && <p className="text-ink-soft">লোড হচ্ছে…</p>}
              {detail && <>
                <div>
                  <p className="font-semibold">দেখেছেন ({detail.seen_total.toLocaleString('bn-BD')})</p>
                  {detail.seen.length === 0 && <p className="text-ink-soft">এখনো কেউ দেখেননি।</p>}
                  <ul className="mt-1 grid gap-0.5">
                    {detail.seen.map((p, i) => <li key={i} className="flex justify-between gap-2"><span>{p.name}</span><span className="text-xs text-ink-soft">{p.at ? dhakaTime(p.at) : 'সময় জানা নেই'}</span></li>)}
                  </ul>
                </div>
                <div>
                  <p className="font-semibold">এখনো দেখেননি ({detail.not_seen_total.toLocaleString('bn-BD')})</p>
                  <p className="text-ink-soft">{detail.not_seen.map(p => p.name).join(', ') || '—'}</p>
                </div>
                {(detail.seen_total > detail.seen.length || detail.not_seen_total > detail.not_seen.length) && <p className="text-xs text-ink-soft">প্রথম ৩০০ জন দেখানো হলো।</p>}
              </>}
            </div>
          )}
        </div>
      ))}
    </Card>
  );
}
