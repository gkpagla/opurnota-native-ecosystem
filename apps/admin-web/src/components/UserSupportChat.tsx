'use client';

import Link from 'next/link';
import { useGoBack } from '../lib/nav';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAdminSession } from '../lib/admin-session';
import { getSupabase } from '../lib/supabase';
import { dhakaTime, taka } from '../lib/format';
import { METHODS, reviewCash, TRX_PATTERN } from '../lib/operations';
import { Badge, Button, Card, Field, Input, Notice, Select } from '../ui/primitives';
import { ReasonDialog } from '../ui/ReasonDialog';
import { attachError, PrivateMedia, useAttachment } from './AttachPicker';
import { AdminCallButton } from './AdminCallButton';
import { MessageActionSheet } from './MessageActionSheet';
import { deleteMedia } from '../lib/story-media';

type Message = { id: string; sender_id: string | null; kind: string; body: string; created_at: string; source_key: string | null; expires_at: string | null; attachment_path?: string | null; media_kind?: 'image' | 'video' | null; media_key?: string | null; media_thumb?: string | null; seen_at?: string | null };
type Deposit = { id: string; paisa: number; status: string; created_at: string };

const COLUMNS = 'id,sender_id,kind,body,created_at,source_key,expires_at';

/** Loads messages with the photo column; on a server that does not have it yet, the same list without it. */
async function selectMessages(db: ReturnType<typeof getSupabase>, userId: string, before: string | null) {
  const run = (columns: string) => {
    let q = db.from('support_messages').select(columns).eq('user_id', userId);
    if (before) q = q.lt('created_at', before);
    return q.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(100);
  };
  const withSeen = await run(COLUMNS + ',attachment_path,media_kind,media_key,media_thumb,seen_at');
  if (!withSeen.error) return withSeen;
  const withMedia = await run(COLUMNS + ',attachment_path,media_kind,media_key,media_thumb');
  if (!withMedia.error) return withMedia;
  const withPhotos = await run(COLUMNS + ',attachment_path');
  return withPhotos.error ? run(COLUMNS) : withPhotos;
}

/** Photo message (Opurnota Admin app / user app). The bucket is private, so it is shown through a short-lived link. */
function ChatPhoto({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    void getSupabase().storage.from('support-photos').createSignedUrl(path, 3600).then(({ data }) => setUrl(data?.signedUrl ?? null));
  }, [path]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="ছবি" className="max-h-64 rounded-xl" /></a> : <p className="text-sm text-ink-soft">ছবি লোড হচ্ছে…</p>;
}

export function UserSupportChat({ userId, expanded = false, inboxHref, allowTemporaryPayment = false }: { userId: string; expanded?: boolean; inboxHref?: string; allowTemporaryPayment?: boolean }) {
  const goBack = useGoBack(inboxHref ?? '/support');
  const { can } = useAdminSession();
  const [sheetFor, setSheetFor] = useState<Message | null>(null);
  const sendId = useRef(crypto.randomUUID());
  const currentUser = useRef(userId);
  currentUser.current = userId;
  const chatRef = useRef<HTMLDivElement>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [deposits, setDeposits] = useState<Deposit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [readFailed, setReadFailed] = useState(false);
  const [returning, setReturning] = useState(false);
  const lastRead = useRef('');
  const pendingReads = useRef(new Map<string, Promise<boolean>>());
  const [draft, setDraft] = useState('');
  const attach = useAttachment();
  const allowPayment = allowTemporaryPayment && can('payouts.manage');
  const [paymentExpiry, setPaymentExpiry] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [resolvedMessage, setResolvedMessage] = useState('');
  const [resolving, setResolving] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [selected, setSelected] = useState<Deposit | null>(null);
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const [method, setMethod] = useState<keyof typeof METHODS>('bkash');
  const [reference, setReference] = useState('');
  const [verified, setVerified] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const canReadPayments = can('payouts.read');
  const canReview = can('payouts.manage');

  const load = useCallback(async () => {
    const db = getSupabase();
    const [m, d, th] = await Promise.all([
      selectMessages(db, userId, null),
      canReadPayments ? db.from('cash_requests').select('id,paisa,status,created_at')
        .eq('user_id', userId).eq('kind', 'deposit').order('created_at', { ascending: false }).limit(30) : Promise.resolve({ data: [], error: null }),
      db.from('support_threads').select('user_seen_at').eq('user_id', userId).maybeSingle(),
    ]);
    if (currentUser.current !== userId) return; // late answer for a previous chat
    setSeenAt((th.data as { user_seen_at: string | null } | null)?.user_seen_at ?? null);
    setLoading(false);
    if (m.error) setError('চ্যাট লোড হয়নি। আবার চেষ্টা করুন।');
    else {
      const latest = (m.data ?? []) as unknown as Message[];
      setMessages(prev => {
        const merged = new Map(prev.map(item => [item.id, item]));
        latest.forEach(item => merged.set(item.id, item));
        return [...merged.values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
      });
      if (latest.length < 100) setHasOlder(false);
      else if (messages.length === 0) setHasOlder(true);
    }
    if (d.error) setError('পেমেন্ট রিকুয়েস্ট লোড হয়নি।');
    else setDeposits((d.data ?? []) as Deposit[]);
  }, [userId, canReadPayments]); // Keep the subscription stable while messages change.

  useEffect(() => {
    setMessages([]); setDeposits([]); setLoading(true); setError(''); setDraft(''); setPaymentExpiry(null); setHasOlder(false);
    void load();
    const db = getSupabase();
    const channel = db.channel('admin-support-' + userId)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'support_messages', filter: 'user_id=eq.' + userId }, () => { void load(); })
      .subscribe(state => { if (state === 'SUBSCRIBED') void load(); });
    return () => { void db.removeChannel(channel); };
  }, [userId, load]);

  useEffect(() => {
    const nextExpiry = Math.min(...messages.flatMap(message =>
      message.expires_at ? [Date.parse(message.expires_at)] : []));
    if (!Number.isFinite(nextExpiry)) return;
    const expire = () => {
      const now = Date.now();
      setMessages(current => current.filter(message => !message.expires_at || Date.parse(message.expires_at) > now));
    };
    const timer = setTimeout(expire, Math.max(0, nextExpiry - Date.now()));
    document.addEventListener('visibilitychange', expire);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', expire);
    };
  }, [messages]);

  const removeMessage = async (id: string) => {
    setError('');
    try {
      const db = getSupabase();
      const { data, error } = await db.rpc('admin_support_delete_message', { p_user: userId, p_message: id });
      if (error) throw new Error('Message removal failed');
      setMessages(current => current.filter(message => message.id !== id));
      const keys = Array.isArray(data) ? (data as string[]) : [];
      if (keys.length) {
        const jwt = (await db.auth.getSession()).data.session?.access_token;
        if (jwt) await deleteMedia(keys, jwt).catch(() => undefined);
      }
    } catch {
      setError('বার্তাটি মুছে ফেলা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setSheetFor(null);
    }
  };

  const latestMessage = messages.at(-1)?.id;
  const markRead = useCallback(async () => {
    if (!latestMessage) return true;
    const key = userId + ':' + latestMessage;
    if (lastRead.current === key) return true;
    const pending = pendingReads.current.get(key);
    if (pending) return pending;

    const save = (async () => {
      try {
        const { error } = await getSupabase().rpc('mark_support_read', { p_user: userId, p_message: latestMessage });
        if (error) throw error;
        lastRead.current = key;
        setReadFailed(false);
        return true;
      } catch {
        setReadFailed(true);
        return false;
      }
    })();
    pendingReads.current.set(key, save);
    try {
      return await save;
    } finally {
      pendingReads.current.delete(key);
    }
  }, [userId, latestMessage]);

  useEffect(() => {
    if (!latestMessage) return;
    let visible = expanded;
    const markVisibleRead = () => {
      if (visible && !document.hidden) void markRead();
    };
    const observer = expanded || !chatRef.current ? null : new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      markVisibleRead();
    });
    if (observer && chatRef.current) observer.observe(chatRef.current);
    markVisibleRead();
    document.addEventListener('visibilitychange', markVisibleRead);
    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', markVisibleRead);
    };
  }, [expanded, latestMessage, markRead]);

  async function returnToInbox() {
    if (!inboxHref || returning) return;
    setReturning(true);
    try {
      if (await markRead()) goBack();
    } finally {
      setReturning(false);
    }
  }

  async function resolve() {
    if (!latestMessage || resolving) return;
    setResolving(true);
    try {
      const { error } = await getSupabase().rpc('admin_support_resolve', { p_user: userId, p_message: latestMessage });
      if (error) throw error;
      setResolvedMessage(latestMessage);
    } catch {
      setError('সমাধান হিসেবে চিহ্নিত করা যায়নি।');
    } finally {
      setResolving(false);
    }
  }

  async function older() {
    const first = messages[0];
    if (!first) return;
    const { data, error: e } = await selectMessages(getSupabase(), userId, first.created_at);
    if (e) { setError('পুরোনো বার্তা লোড হয়নি।'); return; }
    const rows = (data ?? []) as unknown as Message[];
    setMessages(prev => [...rows.reverse().filter(m => !prev.some(p => p.id === m.id)), ...prev]);
    setHasOlder(rows.length === 100);
  }

  async function send() {
    const body = draft.trim();
    if ((!body && !attach.file) || sending) return;
    setSending(true); setError('');
    const db = getSupabase();
    let media = null;
    try { media = await attach.upload(); } catch (err) { setSending(false); setError(attachError(err)); return; }
    const m = media ? { p_media_kind: media.kind, p_media_key: media.key, p_media_thumb: media.thumb, p_media_w: media.w, p_media_h: media.h } : null;
    const { error: e } = paymentExpiry !== null && allowPayment
      ? await db.rpc('admin_send_temporary_payment_message', { p_user_id: userId, p_body: body, p_minutes: paymentExpiry, ...(m ?? {}) })
      : m
        ? await db.rpc('admin_send_support_media', { p_id: sendId.current, p_user_id: userId, p_body: body, ...m })
        : await db.rpc('send_support_message', { p_user_id: userId, p_body: body, p_kind: 'message' });
    setSending(false);
    if (e) { setError('বার্তা পাঠানো যায়নি। অনুমতি ও সংযোগ দেখুন।'); return; }
    sendId.current = crypto.randomUUID();
    setDraft(''); setPaymentExpiry(null); attach.clear(); await load();
  }

  async function approve(reason: string) {
    if (!selected || busy) return;
    setBusy(true); setReviewError('');
    const result = await reviewCash(selected.id, 'approved', method, reference.trim(), reason);
    setBusy(false);
    if (result.state !== 'ok') {
      setReviewError(result.state === 'missing' ? 'পেমেন্ট রিভিউ ফাংশন প্রস্তুত নেই।' : 'অনুমোদন নিশ্চিত হয়নি। রিকুয়েস্টের অবস্থা যাচাই করুন।');
      await load(); return;
    }
    setSelected(null); setConfirming(false); setReference(''); setVerified(false);
    await load();
  }

  return (
    <section id="support-chat" className={expanded ? '-mx-4 scroll-mt-24 sm:mx-0' : 'scroll-mt-24'}>
    <Card className="mt-3 !rounded-none !p-0 sm:!rounded-3xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-3 sm:p-4">
        <div className="flex min-w-0 items-center gap-2">
          {inboxHref && <Button type="button" variant="ghost" className="!min-h-11 !px-2" aria-label="সাপোর্ট ইনবক্সে ফিরুন" disabled={returning || loading} onClick={() => void returnToInbox()}>← <span className="hidden sm:inline">ইনবক্সে ফিরুন</span></Button>}
          <h2 className="font-bold">সাপোর্ট চ্যাট</h2>
          {can('support.manage') && <AdminCallButton userId={userId} />}
        </div>
        {can('support.manage') && latestMessage && <Button variant="secondary" className="!min-h-11" disabled={resolving || resolvedMessage === latestMessage} onClick={() => void resolve()}>সমাধান হয়েছে</Button>}
      </div>
      <div className="grid gap-3 px-3 pt-3 sm:px-5">
      {readFailed && <Notice tone="danger">
        পড়ার স্ট্যাটাস সেভ হয়নি। {inboxHref && <Link className="underline" href={inboxHref}>ইনবক্সে ফিরুন</Link>} <Button type="button" variant="ghost" onClick={() => void markRead()}>আবার চেষ্টা করুন</Button>
      </Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      {canReadPayments && deposits.some(d => d.status === 'pending') && <details className="rounded-2xl border border-line bg-surface-2 p-3">
        <summary className="cursor-pointer font-semibold">অপেক্ষমাণ পেমেন্ট রিকুয়েস্ট ({deposits.filter(d => d.status === 'pending').length.toLocaleString('bn-BD')})</summary>
        <div className="mt-3 grid gap-3">
        {deposits.filter(d => d.status === 'pending').map(d => (
        <div key={d.id} className="grid gap-2 rounded-xl border border-line bg-surface p-3">
          <p className="font-semibold">পেমেন্ট রিকুয়েস্ট · {taka(d.paisa)} <Badge tone="warn">অপেক্ষমাণ</Badge></p>
          <p className="text-xs text-ink-soft">{dhakaTime(d.created_at)}</p>
          {canReview && selected?.id !== d.id && <Button variant="secondary" onClick={() => {
            setSelected(d); setMethod('bkash'); setReference(''); setVerified(false); setReviewError('');
          }}>পেমেন্ট যাচাই করুন</Button>}
          {canReview && selected?.id === d.id && (
            <form className="grid gap-2" onSubmit={e => { e.preventDefault(); if (verified) setConfirming(true); }}>
              <Field label="পেমেন্ট মাধ্যম"><Select value={method} onChange={e => setMethod(e.target.value as keyof typeof METHODS)}>
                {Object.entries(METHODS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </Select></Field>
              <Field label="Transaction ID"><Input required pattern={TRX_PATTERN} value={reference} onChange={e => setReference(e.target.value)} /></Field>
              <label className="flex gap-2 text-sm"><input type="checkbox" required checked={verified} onChange={e => setVerified(e.target.checked)} /> সঠিক পরিমাণের পেমেন্ট পেয়েছি</label>
              <div className="flex gap-2"><Button type="submit">অনুমোদনের পরবর্তী ধাপ</Button><Button variant="ghost" onClick={() => setSelected(null)}>বাতিল</Button></div>
            </form>
          )}
        </div>
      ))}
        </div>
      </details>}
      </div>
      <div ref={chatRef} className={`flex flex-col gap-3 bg-surface-2 p-3 sm:p-5 ${expanded ? 'min-h-[45dvh]' : 'min-h-52 max-h-96 overflow-y-auto'}`} aria-live="polite">
        {hasOlder && <Button variant="ghost" onClick={() => void older()}>পুরোনো বার্তা দেখুন</Button>}
        {loading && <p>লোড হচ্ছে…</p>}
        {!loading && !messages.length && <p className="text-sm text-ink-soft">এখনও কোনো বার্তা নেই।</p>}
        {messages.map(m => <div key={m.id} className={`flex w-full ${m.sender_id === userId ? 'justify-start' : m.sender_id === null ? 'justify-center' : 'justify-end'}`}>
          <div onClick={e => { if (can('support.manage') && !(e.target as HTMLElement).closest('a,button,video,summary,input,textarea')) setSheetFor(m); }}
            className={`${can('support.manage') ? 'cursor-pointer ' : ''}min-w-0 max-w-[86%] rounded-2xl border px-3.5 py-2.5 shadow-sm sm:max-w-[75%] ${m.sender_id === userId ? 'rounded-bl-md border-line bg-surface' : m.sender_id === null ? 'border-line bg-surface-3' : 'rounded-br-md border-primary/25 bg-primary/10'}`}>
            <p className="mb-1 text-xs font-semibold text-ink-soft">{m.expires_at ? 'অস্থায়ী পেমেন্ট তথ্য' : m.kind === 'payment' ? 'পেমেন্ট' : m.kind === 'withdrawal' ? 'উত্তোলন' : m.kind === 'report' ? 'রিপোর্ট' : m.sender_id === userId ? 'ব্যবহারকারী' : m.sender_id === null ? 'সিস্টেম' : 'অ্যাডমিন'}</p>
            {m.attachment_path ? <ChatPhoto path={m.attachment_path} /> : <>
              {m.media_kind && m.media_key && <PrivateMedia kind={m.media_kind} mediaKey={m.media_key} thumb={m.media_thumb ?? null} />}
              {!(m.media_kind && /^(📷 ছবি|🎬 ভিডিও)$/.test(m.body)) && <p className="whitespace-pre-wrap break-words text-[15px] leading-6">{m.body}</p>}
            </>}
            <p className="mt-1 text-right text-[11px] text-ink-soft">{dhakaTime(m.created_at)}</p>
            {m.sender_id !== null && m.sender_id !== userId && (
              m.seen_at ? <p className="text-right text-[11px] text-ink-soft">দেখেছেন · {dhakaTime(m.seen_at)}</p>
                : seenAt && seenAt >= m.created_at ? <p className="text-right text-[11px] text-ink-soft">দেখেছেন</p>
                : <p className="text-right text-[11px] text-ink-soft">এখনো দেখেননি</p>
            )}
          </div>
        </div>)}
      </div>
      {sheetFor && (
        <MessageActionSheet preview={sheetFor.media_kind && /^(📷 ছবি|🎬 ভিডিও)$/.test(sheetFor.body) ? sheetFor.body : sheetFor.body.slice(0, 120)}
          note={sheetFor.kind === 'payment' || sheetFor.kind === 'withdrawal' ? 'শুধু চ্যাটের মেসেজ মুছবে। পেমেন্ট বা উত্তোলনের হিসাব বদলাবে না।' : undefined}
          onClose={() => setSheetFor(null)} onDelete={() => removeMessage(sheetFor.id)} />
      )}
      {can('support.manage') && <form className="grid gap-2 border-t border-line bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4" onSubmit={e => { e.preventDefault(); void send(); }}>
        <label className="sr-only" htmlFor="support-reply">অ্যাডমিনের বার্তা</label>
        <textarea id="support-reply" aria-label="অ্যাডমিনের বার্তা" placeholder="বার্তা লিখুন…" className="min-h-14 w-full resize-y rounded-2xl border border-line bg-surface-2 p-3 text-base text-ink placeholder:text-ink-soft" value={draft} onChange={e => setDraft(e.target.value)} required={!attach.file} />
        {attach.picker(sending)}
        {allowPayment && <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={paymentExpiry !== null} disabled={sending}
            onChange={e => setPaymentExpiry(e.target.checked ? 2 : null)} />
          অস্থায়ী পেমেন্ট তথ্য
        </label>}
        {allowPayment && paymentExpiry !== null && <Field label="কতক্ষণ দেখা যাবে">
          <Select value={paymentExpiry} disabled={sending} onChange={e => setPaymentExpiry(Number(e.target.value))}>
            <option value={1}>১ মিনিট</option>
            <option value={2}>২ মিনিট</option>
            <option value={5}>৫ মিনিট</option>
          </Select>
        </Field>}
        <Button type="submit" className="min-h-12 w-full sm:justify-self-end sm:w-auto" disabled={sending || (!draft.trim() && !attach.file)}>{sending ? 'পাঠানো হচ্ছে…' : 'বার্তা পাঠান'}</Button>
      </form>}
      <ReasonDialog
        reasons={["পেমেন্ট যাচাই করা হয়েছে"]}
        open={confirming} title="পেমেন্ট অনুমোদন করবেন?" summary={selected ? taka(selected.paisa) + ' · ' + reference : ''}
        confirmLabel="অনুমোদন" busy={busy} error={reviewError} onConfirm={reason => void approve(reason)}
        onClose={() => { if (!busy) setConfirming(false); }} />
    </Card>
    </section>
  );
}
