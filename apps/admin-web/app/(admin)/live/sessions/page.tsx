import { RequirePermission } from '@/src/components/AdminShell';
import { LiveMonitoringDetails } from '@/src/components/LiveMonitoring';

export default function Page() {
  return <RequirePermission permission="users.read"><LiveMonitoringDetails kind="sessions" /></RequirePermission>;
}
