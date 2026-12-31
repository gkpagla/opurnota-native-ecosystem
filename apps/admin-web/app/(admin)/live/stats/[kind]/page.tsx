'use client';

import { notFound } from 'next/navigation';
import { use } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { SessionStatDetails } from '@/src/components/SessionStats';
import { STAT_KINDS, type StatKind } from '@/src/lib/session-stats';

export default function Page({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = use(params);
  if (!STAT_KINDS.includes(kind as StatKind)) notFound();
  return <RequirePermission permission="users.read"><SessionStatDetails kind={kind as StatKind} /></RequirePermission>;
}
