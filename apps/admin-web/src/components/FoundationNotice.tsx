'use client';

import { useAdminSession } from '../lib/admin-session';
import { Notice } from '../ui/primitives';

/** Shown on pages that need the sandbox admin foundation migration. */
export function FoundationNotice() {
  const { foundationReady } = useAdminSession();
  if (foundationReady) return null;
  return (
    <Notice tone="warn" title="Admin foundation migration ei project-e apply kora nei">
      Feature flag, maintenance, audit log ar staff role-er jonno{' '}
      <code>supabase/sandbox/migrations/20261214000000_admin_foundation.sql</code> sandbox-e apply korte hobe. Production-e GK-er OK chara
      apply hobe na. Ekhon shob MFA admin full access pacchen (live-er moto).
    </Notice>
  );
}
