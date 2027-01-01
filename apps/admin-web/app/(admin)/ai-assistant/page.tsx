'use client';

import { RequirePermission } from '@/src/components/AdminShell';
import { AiAssistant } from '@/src/components/AiAssistant';
import { PageHeader } from '@/src/ui/primitives';

export default function AiAssistantPage() {
  return <RequirePermission permission="settings.manage">
    <PageHeader title="AI সহকারী" description="প্রশ্নের উত্তর, অটো রিপোর্ট আর Approve চাপলে তবেই কাজ।" />
    <AiAssistant />
  </RequirePermission>;
}
