import type { Metadata } from 'next';
import { PolicyPage } from '@/components/policy-page';

export const metadata: Metadata = { title: 'গোপনীয়তা নীতি | অপূর্ণতা' };

export default function PrivacyPage() {
  return <PolicyPage doc="privacy" />;
}
