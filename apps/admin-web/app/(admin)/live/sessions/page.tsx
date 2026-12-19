import Link from 'next/link';
import { RequirePermission } from '@/src/components/AdminShell';
import { LiveMonitoringDetails } from '@/src/components/LiveMonitoring';

export default function Page() {
  return <RequirePermission permission="users.read"><Link className="mb-3 inline-flex min-h-11 items-center rounded-xl border border-line px-4 font-semibold text-primary-ink" href="/live/sessions/history">History · সেশনের ইতিহাস</Link><LiveMonitoringDetails kind="sessions" /></RequirePermission>;
}
