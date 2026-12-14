import type { Metadata } from 'next';
import { PolicyPage } from '@/components/policy-page';

export const metadata: Metadata = { title: 'শর্তাবলী | অপূর্ণতা' };

export default function TermsPage() {
  return <PolicyPage doc="terms" />;
}
