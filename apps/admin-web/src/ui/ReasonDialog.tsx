'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Field, Textarea } from './primitives';

/**
 * Confirm step for every sensitive change: shows what will change and requires a reason
 * (GK rule: sensitive changes need a reason and an audit log entry).
 */
export function ReasonDialog({
  open,
  title,
  summary,
  reasons,
  confirmLabel = 'Confirm',
  danger,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  summary: ReactNode;
  reasons: readonly string[];
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  error?: string;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState('');

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setReason('');
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-line bg-surface p-0 text-ink shadow-2xl backdrop:bg-brand-ocean/60 backdrop:backdrop-blur-sm"
    >
      <form
        method="dialog"
        className="grid gap-4 p-6"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && reason.trim()) onConfirm(reason.trim());
        }}
      >
        <h2 className="text-lg font-bold">{title}</h2>
        <div className="rounded-xl bg-surface-2 p-3 text-sm">{summary}</div>
        <ReasonShortcuts reasons={reasons} value={reason} onSelect={setReason} disabled={busy} />
        <Field label="কারণ" hint="কারণটি অডিট লগে থাকবে। সর্বোচ্চ ৫০০ অক্ষর।">
          <Textarea
            required
            rows={3}
            maxLength={500}
            value={reason}
            disabled={busy}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        {error && <p role="alert" className="text-sm font-semibold text-danger-ink">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            ফিরে যান
          </Button>
          <Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={busy || !reason.trim()}>
            {busy ? "Saving…" : confirmLabel}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

export function ReasonShortcuts({ reasons, value, onSelect, disabled }: {
  reasons: readonly string[];
  value: string;
  onSelect: (reason: string) => void;
  disabled?: boolean;
}) {
  return <div role="group" aria-label="কারণের শর্টকাট" className="flex flex-wrap gap-2">
    {reasons.map(reason => <Button
      key={reason}
      type="button"
      variant={value === reason ? 'primary' : 'secondary'}
      aria-pressed={value === reason}
      disabled={disabled}
      onClick={() => onSelect(reason)}
    >{reason}</Button>)}
  </div>;
}
