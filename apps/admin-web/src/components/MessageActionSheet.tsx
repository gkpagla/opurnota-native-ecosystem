'use client';

import { useEffect, useState } from 'react';
import { Button } from '../ui/primitives';

/**
 * Mobile-style bottom sheet that opens when the admin taps a chat message.
 * Step 1: the action ("মেসেজ মুছুন"). Step 2: a clear confirm ("সবার জন্য মুছে যাবে"). The delete itself is done by onDelete.
 */
export function MessageActionSheet({ preview, note, disabled, onClose, onDelete, children }: {
  preview: string; note?: string; disabled?: boolean; onClose: () => void; onDelete: () => Promise<void>; children?: React.ReactNode;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  async function remove() {
    setBusy(true);
    try { await onDelete(); } finally { setBusy(false); }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="মেসেজের অপশন" className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
      onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="w-full max-w-sm rounded-t-3xl bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl sm:rounded-3xl">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line sm:hidden" />
        <p className="line-clamp-2 break-words rounded-xl bg-surface-2 px-3 py-2 text-sm text-ink-soft">{preview}</p>
        {!confirming && children && <div className="mt-3 grid max-h-[40vh] gap-3 overflow-y-auto text-sm">{children}</div>}
        {!confirming ? (
          <div className="mt-3 grid gap-2">
            <button type="button" disabled={disabled}
              className="flex min-h-12 items-center gap-3 rounded-2xl px-3 text-left font-semibold text-danger-ink hover:bg-surface-2 disabled:opacity-50"
              onClick={() => setConfirming(true)}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m2 0-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m5 5v6m4-6v6" />
              </svg>
              মেসেজ মুছুন
            </button>
            <Button variant="ghost" className="min-h-12" onClick={onClose}>বন্ধ করুন</Button>
          </div>
        ) : (
          <div className="mt-3 grid gap-2">
            <p className="text-sm font-semibold text-danger-ink">এই মেসেজটি সবার জন্য মুছে যাবে। ফেরানো যাবে না।</p>
            {note && <p className="text-xs text-ink-soft">{note}</p>}
            <Button variant="danger" className="min-h-12" disabled={busy || disabled} onClick={() => void remove()}>{busy ? 'মুছছে…' : 'হ্যাঁ, মুছুন'}</Button>
            <Button variant="ghost" className="min-h-12" disabled={busy} onClick={() => setConfirming(false)}>না</Button>
          </div>
        )}
      </div>
    </div>
  );
}
