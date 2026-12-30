'use client';

import { useState } from 'react';
import { Button } from '../ui/primitives';
import { ScreenShareCard } from './ScreenShareCard';

/**
 * Audio-call icon for an admin chat. Opens a small sheet with the existing free admin-to-user call
 * (rings on the user's phone, never during a paid call). Closing the sheet while it rings or talks ends the call.
 */
export function AdminCallButton({ userId, name }: { userId: string; name?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label={name ? `${name}-কে অডিও কল করুন` : 'অডিও কল করুন'} title="অডিও কল"
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-primary hover:bg-surface-2"
        onClick={() => setOpen(true)}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
        </svg>
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label="অডিও কল" className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center">
          <div className="w-full max-w-sm rounded-3xl bg-surface p-3 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <p className="min-w-0 truncate font-bold">{name ?? 'অডিও কল'}</p>
              <Button variant="ghost" onClick={() => setOpen(false)}>বন্ধ করুন</Button>
            </div>
            <ScreenShareCard userId={userId} kind="call" />
          </div>
        </div>
      )}
    </>
  );
}
