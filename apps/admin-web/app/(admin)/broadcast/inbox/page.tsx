'use client';

import { RequirePermission } from '@/src/components/AdminShell';
import { InboxMessageCard } from '@/src/components/InboxMessageCard';
import { PageHeader } from '@/src/ui/primitives';

export default function InboxMessagePage() {
  return <RequirePermission permission="notices.manage">
    <PageHeader title="ইনবক্স মেসেজ" description="Send one text to the inbox of all Guests or all Listeners." />
    <div className="max-w-xl"><InboxMessageCard /></div>
  </RequirePermission>;
}
