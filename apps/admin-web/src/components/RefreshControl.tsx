'use client';

import { clockLabel } from '@/src/lib/session-stats';

/** Refresh button with visible feedback: Refreshing… / Updated <Dhaka time> / failure line. Ignores taps while loading. */
export function RefreshControl({ loading, updatedAt, failed, onRefresh }: { loading: boolean; updatedAt: Date | null; failed: boolean; onRefresh: () => void }) {
  return (
    <div className="mt-2 flex items-center justify-between gap-3">
      <p role="status" aria-live="polite" className={`min-w-0 text-xs ${failed && !loading ? 'text-danger-ink' : 'text-ink-soft'}`}>
        {loading ? 'Refreshing…' : failed ? 'Refresh failed. Showing earlier numbers.' : updatedAt ? `Updated ${clockLabel(updatedAt)}` : ' '}
      </p>
      <button type="button" disabled={loading} onClick={() => { if (!loading) onRefresh(); }}
        className="min-h-11 shrink-0 rounded-xl border border-line px-4 text-sm font-semibold text-primary-ink disabled:opacity-60">
        {loading ? 'Refreshing…' : 'Refresh'}
      </button>
    </div>
  );
}
