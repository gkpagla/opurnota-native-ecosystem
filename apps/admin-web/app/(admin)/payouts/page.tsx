import { RequirePermission } from '@/src/components/AdminShell';
import { CashRequestQueue } from '@/src/components/CashRequestQueue';
import { PageHeader } from '@/src/ui/primitives';

export default function PayoutsPage() {
  return (
    <RequirePermission permission="payouts.read">
      <PageHeader
        title="Withdrawals &amp; deposits"
        description="Transaction reference, withdrawal day (10th, 20th, 30th) and amount are checked on the server. Every decision’s reason is written to the audit log."
      />
      <CashRequestQueue />
    </RequirePermission>
  );
}
