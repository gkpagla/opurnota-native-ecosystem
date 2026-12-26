'use client';

import { RequirePermission } from '@/src/components/AdminShell';
import { LiveMessageCard } from '@/src/components/LiveMessageCard';
import { PageHeader } from '@/src/ui/primitives';

export default function LiveMessagePage() {
  return <RequirePermission permission="notices.manage">
    <PageHeader title="লাইভ মেসেজ পাঠান" description="এই মুহূর্তে যারা live, শুধু তাদের ইনবক্সে একটি মেসেজ।" />
    <div className="max-w-xl"><LiveMessageCard /></div>
  </RequirePermission>;
}
