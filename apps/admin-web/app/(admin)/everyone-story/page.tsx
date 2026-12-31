'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { AdminCallButton } from '@/src/components/AdminCallButton';
import { MessageActionSheet } from '@/src/components/MessageActionSheet';
import { useAdminSession } from '@/src/lib/admin-session';
import { getSupabase } from '@/src/lib/supabase';
import { Button, Card, Notice, PageHeader, Switch } from '@/src/ui/primitives';
import { useViewOnly } from '@/src/ui/view-only';
import { deleteMedia, fetchUsage, prepareImage, prepareVideo, uploadPrepared, type Usage } from '@/src/lib/story-media';

export default function StorySettings() {
  return <RequirePermission permission="settings.manage"><Allowance /><AdminChat /></RequirePermission>;
}

type StoryMessage = {
  id: string; body: string; sent_at: string; sender: string; nickname: string; role: 'a' | 'b' | 'admin';
  media_kind: 'image' | 'video' | null; media_key: string | null; media_thumb: string | null; media_w: number | null; media_h: number | null;
  reactions?: Array<{ emoji: string; name: string; role: 'a' | 'b' | 'admin' }>;
};
const gb = (n: number) => (n / 1073741824).toFixed(2) + ' GB';

/** Read the group and write in it as "অ্যাডমিন". No charge, no daily limit. */
function GroupSeen({ id }: { id: string }) {
  const [seen, setSeen] = useState<Array<{ name: string; role: string; at: string }> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void Promise.resolve(getSupabase().rpc('admin_story_seen', { p_id: id })).then(({ data, error }) => {
      if (!live) return;
      if (error) setFailed(true); else setSeen(((data as { seen?: Array<{ name: string; role: string; at: string }> })?.seen) ?? []);
    });
    return () => { live = false; };
  }, [id]);
  const time = (iso: string) => new Date(iso).toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <div>
      <p className="font-semibold">কে দেখেছেন{seen ? ' (' + seen.length.toLocaleString('bn-BD') + ')' : ''}</p>
      {failed && <p className="text-ink-soft">লোড হয়নি।</p>}
      {!failed && !seen && <p className="text-ink-soft">লোড হচ্ছে…</p>}
      {seen && seen.length === 0 && <p className="text-ink-soft">এখনো কেউ দেখেননি (বা যাদের অ্যাপ আপডেট হয়নি তাদের হিসাব নেই)।</p>}
      <ul className="mt-1 grid gap-0.5">
        {seen?.map((p, i) => <li key={i} className="flex justify-between gap-2"><span>{p.name}</span><span className="text-xs text-ink-soft">{time(p.at)}</span></li>)}
      </ul>
      {seen && seen.length > 0 && <p className="mt-1 text-xs text-ink-soft">শুধু যাদের অ্যাপ আপডেট হয়েছে তাদের দেখা যায়।</p>}
    </div>
  );
}

function AdminChat() {
  const [rows, setRows] = useState<StoryMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const pending = useRef<{ id: string; text: string } | null>(null);
  const [base, setBase] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState('');
  const [usage, setUsage] = useState<Usage | null>(null);
  const [sheetFor, setSheetFor] = useState<StoryMessage | null>(null);
  const [openReact, setOpenReact] = useState<string | null>(null);
  const viewOnly = useViewOnly();
  const { can } = useAdminSession();
  const uploaded = useRef<{ file: File; key: string; thumb: string | null; kind: 'image' | 'video'; w: number; h: number } | null>(null);

  const loadUsage = useCallback(async () => {
    try {
      const { data } = await getSupabase().auth.getSession();
      if (data.session) setUsage(await fetchUsage(data.session.access_token));
    } catch { /* the media Worker may not be deployed yet; the page still works for text */ }
  }, []);

  const load = useCallback(async () => {
    try {
      const { data, error } = await getSupabase().rpc('admin_story_feed');
      if (error) throw new Error(error.message);
      setRows((data?.messages ?? []) as StoryMessage[]);
      setBase(typeof data?.media_base === 'string' ? data.media_base : '');
      setLoaded(true);
    } catch {
      setNote({ ok: false, text: 'গ্রুপের মেসেজ লোড করা যায়নি।' });
    }
  }, []);

  useEffect(() => {
    void load();
    void loadUsage();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30000);
    return () => clearInterval(timer);
  }, [load, loadUsage]);

  async function remove(id: string) {
    setNote(null);
    try {
      const { data, error } = await getSupabase().rpc('admin_story_delete', { p_id: id });
      if (error) throw new Error(error.message);
      const keys = Array.isArray(data) ? (data as string[]) : [];
      if (keys.length) {
        const session = (await getSupabase().auth.getSession()).data.session;
        if (session) await deleteMedia(keys, session.access_token).catch(() => undefined);
      }
      setSheetFor(null);
      setNote({ ok: true, text: 'মেসেজটি সবার জন্য মুছে ফেলা হয়েছে।' });
      await load();
      void loadUsage();
    } catch {
      setSheetFor(null);
      setNote({ ok: false, text: 'মুছে ফেলা যায়নি। আবার চেষ্টা করুন।' });
    }
  }

  async function send() {
    const text = draft.trim();
    if ((!text && !file) || busy) return;
    if (pending.current?.text !== text) pending.current = { id: crypto.randomUUID(), text };
    setBusy(true);
    setNote(null);
    try {
      if (file) {
        let up = uploaded.current?.file === file ? uploaded.current : null;
        if (!up) {
          const { data } = await getSupabase().auth.getSession();
          const jwt = data.session?.access_token;
          if (!jwt) throw new Error('auth');
          setProgress('ফাইল ছোট করা হচ্ছে…');
          const prepared = file.type.startsWith('video/') ? await prepareVideo(file, f => setProgress('ভিডিও ছোট করা হচ্ছে… ' + Math.round(f * 100) + '%')) : await prepareImage(file);
          if (prepared.note) setNote({ ok: true, text: 'ভিডিও ছোট করা যায়নি, আসল ভিডিওটাই পাঠানো হচ্ছে।' });
          setProgress('আপলোড হচ্ছে…');
          const r = await uploadPrepared(prepared, jwt, f => setProgress('আপলোড হচ্ছে… ' + Math.round(f * 100) + '%'));
          up = { file, key: r.key, thumb: r.thumb, kind: prepared.kind, w: prepared.w, h: prepared.h };
          uploaded.current = up;
        }
        const { error } = await getSupabase().rpc('admin_story_send_media', {
          p_id: pending.current.id, p_body: text, p_kind: up.kind, p_key: up.key, p_thumb: up.thumb, p_w: up.w, p_h: up.h,
        });
        if (error) throw new Error(error.message);
        uploaded.current = null;
        setFile(null);
        void loadUsage();
      } else {
        const { error } = await getSupabase().rpc('admin_story_send', { p_id: pending.current.id, p_body: text });
        if (error) throw new Error(error.message);
      }
      pending.current = null;
      setDraft('');
      await load();
    } catch (e) {
      const m = e instanceof Error ? e.message : '';
      setNote({ ok: false, text: m === 'cap' ? 'স্টোরেজ লিমিট (৯ জিবি) পূর্ণ, নতুন ফাইল পাঠানো যাবে না।'
        : m === 'cannot_convert' ? 'এই ভিডিও এই ব্রাউজারে ছোট করা যায়নি। MP4 ভিডিও দিন বা কম্পিউটার থেকে চেষ্টা করুন।'
        : 'পাঠানো যায়নি। আবার চেষ্টা করুন।' });
    } finally {
      setBusy(false);
      setProgress('');
    }
  }

  const ordered = [...rows].reverse();
  const time = (iso: string) => new Date(iso).toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  return (
    <Card className="mt-4 grid max-w-lg gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold">গ্রুপে অ্যাডমিনের মেসেজ</h2>
        <Button variant="secondary" onClick={() => void load()}>রিফ্রেশ</Button>
      </div>
      <p className="text-sm text-ink-soft">এখানে লিখলে মেসেজটি “অ্যাডমিন” নামে গ্রুপে যাবে। এতে কোনো চার্জ কাটে না। প্রতিটি পেমেন্টের সারাংশও এখানে নিজে থেকে আসে।</p>
      <div className="grid max-h-96 gap-2 overflow-y-auto rounded-2xl border border-line bg-surface p-3">
        {!loaded && <p className="text-sm text-ink-soft">লোড হচ্ছে…</p>}
        {loaded && ordered.length === 0 && <p className="text-sm text-ink-soft">গত ৭ দিনে কোনো মেসেজ নেই।</p>}
        {ordered.map(m => (
          <div key={m.id} className={'grid gap-1 rounded-xl bg-surface-2 p-3 ' + (viewOnly ? '' : 'cursor-pointer active:bg-surface-3')}
            onClick={e => { if (!viewOnly && !(e.target as HTMLElement).closest('a,button,video,summary,input,textarea')) setSheetFor(m); }}>
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-soft">
              <span className="font-bold text-ink">{m.nickname}</span>
              {m.role !== 'admin' && can('support.manage') && <AdminCallButton userId={m.sender} name={m.nickname} />}
              {m.role === 'admin' && <span className="rounded-full bg-primary px-2 py-0.5 font-bold text-on-primary">Admin</span>}
              {m.role === 'a' && <span>Guest</span>}
              {m.role === 'b' && <span>শ্রোতা</span>}
              <span>{time(m.sent_at)}</span>
            </div>
            {m.media_kind === 'image' && m.media_key && base && (
              <a href={base + m.media_key} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={base + m.media_key} alt="" loading="lazy" className="max-h-72 rounded-xl" />
              </a>
            )}
            {m.media_kind === 'video' && m.media_key && base && (
              <video src={base + m.media_key} poster={m.media_thumb ? base + m.media_thumb : undefined} controls preload="none" className="max-h-72 rounded-xl" />
            )}
            {!(m.media_kind && /^(📷 ছবি|🎬 ভিডিও)$/.test(m.body)) && <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>}
            {!!m.reactions?.length && (
              <div className="grid gap-1">
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(m.reactions.reduce<Record<string, string[]>>((acc, r) => { (acc[r.emoji] ??= []).push(r.name); return acc; }, {})).map(([emoji, names]) => {
                    const key = m.id + emoji;
                    return (
                      <button key={emoji} type="button" onClick={() => setOpenReact(openReact === key ? null : key)}
                        className={'inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 text-sm ' + (openReact === key ? 'border-primary bg-surface-2' : 'border-line bg-surface')}>
                        <span>{emoji}</span><span className="text-xs font-semibold">{names.length}</span>
                      </button>
                    );
                  })}
                </div>
                {Object.entries(m.reactions.reduce<Record<string, string[]>>((acc, r) => { (acc[r.emoji] ??= []).push(r.name); return acc; }, {}))
                  .filter(([emoji]) => openReact === m.id + emoji)
                  .map(([emoji, names]) => (
                    <p key={emoji} className="rounded-xl bg-surface-2 px-3 py-2 text-xs text-ink-soft">{emoji} {names.join(', ')}</p>
                  ))}
              </div>
            )}
          </div>
        ))}
      </div>
      {sheetFor && (
        <MessageActionSheet preview={sheetFor.media_kind && /^(📷 ছবি|🎬 ভিডিও)$/.test(sheetFor.body) ? sheetFor.body : sheetFor.body.slice(0, 120)}
          disabled={viewOnly} onClose={() => setSheetFor(null)} onDelete={() => remove(sheetFor.id)}>
          {!!sheetFor.reactions?.length && (
            <div>
              <p className="font-semibold">রিঅ্যাকশন</p>
              <ul className="mt-1 grid gap-0.5">
                {sheetFor.reactions.map((r, i) => <li key={i}>{r.emoji} {r.name}</li>)}
              </ul>
            </div>
          )}
          <GroupSeen id={sheetFor.id} />
        </MessageActionSheet>
      )}
      <p className="text-xs text-ink-soft">কোনো মেসেজে চাপ দিলে মুছে ফেলার অপশন আসবে।</p>
      {usage && (
        <p className="text-xs text-ink-soft">
          R2 স্টোরেজ: {gb(usage.used)} / {gb(usage.cap)} (গ্রুপের ফাইল {gb(usage.media)}, অ্যাপ আপডেট ও APK {gb(usage.ota)}, রেকর্ডিং {gb(usage.rec)})। ৭ দিন পর গ্রুপের ফাইল নিজে মুছে যায়।
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label className={'inline-flex min-h-10 cursor-pointer items-center rounded-xl border border-line bg-surface px-4 text-sm font-semibold ' + (busy || viewOnly ? 'pointer-events-none opacity-50' : '')}>
          ছবি বা ভিডিও বাছুন
          <input type="file" accept="image/*,video/*" className="hidden" disabled={busy || viewOnly}
            onChange={event => { setFile(event.target.files?.[0] ?? null); uploaded.current = null; setNote(null); event.target.value = ''; }} />
        </label>
        {file && <span className="min-w-0 break-all text-sm">{file.name}</span>}
        {file && !busy && <Button variant="ghost" onClick={() => { setFile(null); uploaded.current = null; }}>বাদ দিন</Button>}
      </div>
      {progress && <p className="text-sm text-ink-soft">{progress}</p>}
      <textarea value={draft} rows={3} disabled={busy} placeholder={file ? 'ক্যাপশন লিখুন (না লিখলেও চলবে)…' : 'মেসেজ লিখুন…'}
        className="rounded-xl border border-line bg-surface p-3"
        onChange={event => { setDraft(event.target.value); setNote(null); }} />
      <Button disabled={busy || (!draft.trim() && !file)} onClick={() => void send()}>{busy ? 'পাঠানো হচ্ছে…' : 'পাঠান'}</Button>
      {note && <Notice tone={note.ok ? 'ok' : 'danger'}>{note.text}</Notice>}
    </Card>
  );
}

function Allowance() {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  async function sync(limit?: number) {
    setBusy(true);
    setMessage('');
    try {
      const { data, error } = await getSupabase().rpc('admin_story_limit', { p_limit: limit ?? null });
      if (error) throw new Error(error.message);
      setValue(data == null ? '' : String(data));
      setFailed(false);
      if (limit !== undefined) setMessage('দৈনিক লিমিট সেভ হয়েছে।');
    } catch {
      setFailed(true);
      setMessage(limit === undefined ? 'লিমিট লোড করা যায়নি।' : 'সেভ করা যায়নি।');
    } finally {
      setBusy(false);
    }
  }

  const [on, setOn] = useState<boolean | null>(null);
  const [onMsg, setOnMsg] = useState('');
  async function toggle(next?: boolean) {
    setOnMsg('');
    const { data, error } = await getSupabase().rpc('admin_story_enabled', { p_enabled: next ?? null });
    if (error) { setOnMsg('সুইচ বদলানো যায়নি।'); return; }
    setOn(Boolean(data));
    if (next !== undefined) setOnMsg(next ? 'গ্রুপ চ্যাট চালু হয়েছে।' : 'গ্রুপ চ্যাট বন্ধ হয়েছে।');
  }

  const [guestOn, setGuestOn] = useState<boolean | null>(null);
  async function toggleGuest(next?: boolean) {
    setOnMsg('');
    const { data, error } = await getSupabase().rpc('admin_story_guest_enabled', { p_enabled: next ?? null });
    if (error) { setOnMsg('সুইচ বদলানো যায়নি।'); return; }
    setGuestOn(Boolean(data));
    if (next !== undefined) setOnMsg(next ? 'গেস্টদের গ্রুপ চ্যাট চালু হয়েছে।' : 'গেস্টদের গ্রুপ চ্যাট বন্ধ হয়েছে।');
  }

  const [adminOnly, setAdminOnly] = useState<boolean | null>(null);
  async function toggleAdminOnly(next?: boolean) {
    setOnMsg('');
    const { data, error } = await getSupabase().rpc('admin_story_admin_only', { p_enabled: next ?? null });
    if (error) { setOnMsg('সুইচ বদলানো যায়নি।'); return; }
    setAdminOnly(Boolean(data));
    if (next !== undefined) setOnMsg(next ? 'এখন শুধু অ্যাডমিন মেসেজ দিতে পারবেন।' : 'সবাই আবার মেসেজ দিতে পারবে।');
  }

  useEffect(() => { void sync(); void toggle(); void toggleGuest(); void toggleAdminOnly(); }, []);

  return (
    <>
      <PageHeader title="সবাই মিলে গল্প" description="প্রত্যেক শ্রোতার জন্য দৈনিক গ্রুপ চ্যাটের ফ্রি মেসেজ নির্ধারণ করুন।" />
      <Card className="mb-4 grid max-w-lg gap-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-ink">গ্রুপ চ্যাট চালু/বন্ধ</p>
            <p className="text-sm text-ink-soft">বন্ধ করলে অ্যাপে গ্রুপ চ্যাট লুকাবে ও নতুন মেসেজ যাবে না। পুরনো মেসেজ থাকবে।</p>
          </div>
          <Switch label="গ্রুপ চ্যাট" checked={on === true} disabled={on === null} onChange={next => void toggle(next)} />
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-line pt-3">
          <div>
            <p className="font-semibold text-ink">গেস্টদের জন্য গ্রুপ চ্যাট</p>
            <p className="text-sm text-ink-soft">বন্ধ করলে গেস্ট হোমে গ্রুপ চ্যাট দেখাবে না ও মেসেজ দিতে পারবে না। শ্রোতাদের চলবে।</p>
          </div>
          <Switch label="গেস্টদের গ্রুপ চ্যাট" checked={guestOn === true} disabled={guestOn === null} onChange={next => void toggleGuest(next)} />
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-line pt-3">
          <div>
            <p className="font-semibold text-ink">শুধু অ্যাডমিন লিখবে</p>
            <p className="text-sm text-ink-soft">চালু করলে শ্রোতা ও গেস্ট শুধু দেখতে পারবে, মেসেজ দিতে পারবে না। অ্যাডমিন লিখতে পারবে।</p>
          </div>
          <Switch label="শুধু অ্যাডমিন লিখবে" checked={adminOnly === true} disabled={adminOnly === null} onChange={next => void toggleAdminOnly(next)} />
        </div>
        {onMsg && <Notice tone={onMsg.includes('যায়নি') ? 'danger' : 'ok'}>{onMsg}</Notice>}
      </Card>
      <Card className="grid max-w-lg gap-4">
        <label className="grid gap-2">
          দৈনিক ফ্রি SMS
          <input type="number" min="0" step="1" value={value} disabled={busy}
            className="rounded-xl border border-line bg-surface p-3"
            onChange={event => { setValue(event.target.value); setMessage(''); }} />
        </label>
        <p className="text-sm text-ink-soft">প্রথমবার সেভ করলে গ্রুপ চ্যাট চালু হবে। ০ দিলে প্রথম মেসেজ থেকেই শ্রোতার নিয়মিত চার্জ কাটবে।</p>
        <Button disabled={busy || !/^\d+$/.test(value) || Number(value) > 2147483647}
          onClick={() => void sync(Number(value))}>সেভ করুন</Button>
        {message && <Notice tone={failed ? 'danger' : 'ok'}>{message}</Notice>}
      </Card>
    </>
  );
}
