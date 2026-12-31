'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { getSupabase } from '../lib/supabase';
import { prepareImage, prepareVideo, signSupportUrls, uploadPrepared } from '../lib/story-media';
import { useViewOnly } from '../ui/view-only';

export type AttachedMedia = { kind: 'image' | 'video'; key: string; thumb: string | null; w: number; h: number };

/**
 * Photo/video for admin messages to users (inbox, live, 1:1 support, payment message). Same rules as the group chat:
 * photo up to 2048 px, video 720p, no time limit. Files are private (keys start with "s-"). The upload happens when
 * the admin sends, and is remembered, so a retry after a network failure does not upload twice.
 */
export function useAttachment() {
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState('');
  const [note, setNote] = useState('');
  const done = useRef<{ file: File; media: AttachedMedia } | null>(null);
  const viewOnly = useViewOnly();

  const clear = useCallback(() => { setFile(null); done.current = null; setNote(''); setProgress(''); }, []);

  /** Uploads the chosen file (if any). Returns null when there is no file. Throws 'cap' / 'cannot_convert' / 'upload_failed'. */
  const upload = useCallback(async (): Promise<AttachedMedia | null> => {
    if (!file) return null;
    if (done.current?.file === file) return done.current.media;
    const { data } = await getSupabase().auth.getSession();
    const jwt = data.session?.access_token;
    if (!jwt) throw new Error('auth');
    try {
      setProgress('ফাইল ছোট করা হচ্ছে…');
      const prepared = file.type.startsWith('video/')
        ? await prepareVideo(file, f => setProgress('ভিডিও ছোট করা হচ্ছে… ' + Math.round(f * 100) + '%'))
        : await prepareImage(file);
      if (prepared.note) setNote('ভিডিও ছোট করা যায়নি, আসল ভিডিওটাই পাঠানো হচ্ছে।');
      setProgress('আপলোড হচ্ছে…');
      const r = await uploadPrepared(prepared, jwt, f => setProgress('আপলোড হচ্ছে… ' + Math.round(f * 100) + '%'), 's-');
      const media = { kind: prepared.kind, key: r.key, thumb: r.thumb, w: prepared.w, h: prepared.h };
      done.current = { file, media };
      return media;
    } finally {
      setProgress('');
    }
  }, [file]);

  const picker = (disabled: boolean): ReactNode => (
    <div className="grid gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <label className={'inline-flex min-h-10 cursor-pointer items-center rounded-xl border border-line bg-surface px-4 text-sm font-semibold ' + (disabled || viewOnly ? 'pointer-events-none opacity-50' : '')}>
          ছবি বা ভিডিও বাছুন
          <input type="file" accept="image/*,video/*" className="hidden" disabled={disabled || viewOnly}
            onChange={e => { setFile(e.target.files?.[0] ?? null); done.current = null; setNote(''); e.target.value = ''; }} />
        </label>
        {file && <span className="min-w-0 break-all text-sm">{file.name}</span>}
        {file && !disabled && <button type="button" className="min-h-10 px-2 text-sm font-semibold underline" onClick={clear}>বাদ দিন</button>}
      </div>
      {progress && <p className="text-sm text-ink-soft">{progress}</p>}
      {note && <p className="text-sm text-ink-soft">{note}</p>}
    </div>
  );

  return { file, clear, upload, picker, progress };
}

export function attachError(e: unknown): string {
  const m = e instanceof Error ? e.message : '';
  return m === 'cap' ? 'স্টোরেজ লিমিট (৯ জিবি) পূর্ণ, নতুন ফাইল পাঠানো যাবে না।'
    : m === 'cannot_convert' ? 'এই ভিডিও এই ব্রাউজারে ছোট করা যায়নি। MP4 ভিডিও দিন বা কম্পিউটার থেকে চেষ্টা করুন।'
    : 'ফাইল পাঠানো যায়নি। আবার চেষ্টা করুন।';
}

/** Shows a private support/inbox file (photo, or video with controls) using a fresh one-hour link each time it is opened. */
export function PrivateMedia({ kind, mediaKey, thumb }: { kind: 'image' | 'video'; mediaKey: string; thumb: string | null }) {
  const [urls, setUrls] = useState<Record<string, string> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void getSupabase().auth.getSession()
      .then(({ data }) => (data.session ? signSupportUrls([mediaKey, ...(thumb ? [thumb] : [])], data.session.access_token) : {}))
      .then(u => { if (live) setUrls(u); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [mediaKey, thumb]);
  if (failed) return <p className="text-sm text-ink-soft">ফাইল লোড করা যায়নি (৭ দিন পর ফাইল মুছে যায়)।</p>;
  const url = urls?.[mediaKey];
  if (!urls) return <p className="text-sm text-ink-soft">লোড হচ্ছে…</p>;
  if (!url) return <p className="text-sm text-ink-soft">ফাইলটি আর পাওয়া যাচ্ছে না (৭ দিন পর মুছে যায়)।</p>;
  if (kind === 'image') {
    // eslint-disable-next-line @next/next/no-img-element
    return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="" loading="lazy" className="max-h-72 rounded-xl" onError={() => setFailed(true)} /></a>;
  }
  return <video src={url} poster={thumb ? urls[thumb] : undefined} controls preload="none" className="max-h-72 rounded-xl" onError={() => setFailed(true)} />;
}
