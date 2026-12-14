import type { Metadata } from 'next';
import { PolicyPage } from '@/components/policy-page';

export const metadata: Metadata = { title: 'টাকা ফেরত নীতি | অপূর্ণতা' };

export default function RefundPage() {
  return <PolicyPage doc="refund" />;
}
