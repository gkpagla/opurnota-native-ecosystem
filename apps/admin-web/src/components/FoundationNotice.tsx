'use client';

import { useAdminSession } from '../lib/admin-session';
import { Notice } from '../ui/primitives';

/** Shown on pages that need the sandbox admin foundation migration. */
export function FoundationNotice() {
  const { foundationReady } = useAdminSession();
  if (foundationReady) return null;
  return (
    <Notice tone="warn" title="অ্যাডমিন foundation মাইগ্রেশন এই project-এ প্রয়োগ করা নেই">
      রক্ষণাবেক্ষণ, নিরীক্ষা লগ আর কর্মী ভূমিকার জন্য{' '}
      <code>supabase/sandbox/migrations/20261214000000_admin_foundation.sql</code> পরীক্ষামূলক পরিবেশে apply করতে হবে. প্রোডাকশন-এ জিকের OK ছাড়া
      apply হবে না. এখন সব বহুধাপ যাচাই অ্যাডমিন সম্পূর্ণ প্রবেশাধিকার পাচ্ছেন (লাইভের মতো).
    </Notice>
  );
}
