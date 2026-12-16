'use client';

import { useAdminSession } from '../lib/admin-session';
import { Notice } from '../ui/primitives';

/** Shown on pages that need the sandbox admin foundation migration. */
export function FoundationNotice() {
  const { foundationReady } = useAdminSession();
  if (foundationReady) return null;
  return (
    <Notice tone="warn" title="The admin foundation migration is not applied in this project">
      for maintenance, audit log and staff roles{' '}
      <code>supabase/sandbox/migrations/20261214000000_admin_foundation.sql</code> Must be applied in the sandbox. Production needs GK’s OK
      will not apply. Right now all multi-step verified admins get full access (as on live).
    </Notice>
  );
}
