import { RequirePermission } from '@/src/components/AdminShell';
import { CashRequestQueue } from '@/src/components/CashRequestQueue';
import { PageHeader } from '@/src/ui/primitives';

export default function PayoutsPage() {
  return (
    <RequirePermission permission="payouts.read">
      <PageHeader
        title="Deposit Wallet"
        description="Review wallet deposit requests and their history."
      />
      <CashRequestQueue />
    </RequirePermission>
  );
}
