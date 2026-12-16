'use client';

import { useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { Referrals } from '@/src/components/rewards/Referrals';
import { RewardLedger } from '@/src/components/rewards/RewardLedger';
import { RewardSettingsForm } from '@/src/components/rewards/RewardSettingsForm';
import { TaskRewards } from '@/src/components/rewards/TaskRewards';
import { useAdminSession } from '@/src/lib/admin-session';
import { cx, Notice, PageHeader } from '@/src/ui/primitives';

const TABS = [
  { id: 'ledger', label: "Reward" },
  { id: 'tasks', label: "Task" },
  { id: 'referrals', label: "Referral" },
  { id: 'settings', label: "Settings" },
] as const;

type Tab = (typeof TABS)[number]['id'];

export default function RewardsPage() {
  return (
    <RequirePermission permission="rewards.read">
      <Rewards />
    </RequirePermission>
  );
}

function Rewards() {
  const { can } = useAdminSession();
  const [tab, setTab] = useState<Tab>('ledger');
  const canManage = can('rewards.manage');

  return (
    <>
      <PageHeader
        title="Rewards and referrals"
        description="Task and referral rewards wait in a separate balance. When the waiting period ends, they move once to the main wallet. The reason for each change is written to the audit log."
      />
      <div className="grid gap-4">
        <Notice tone="primary">
          The Cash reward and Referral reward feature settings are still locked off. Release will not send any money unless the feature setting is on. GK will test before enabling on live.
        </Notice>
        {!canManage && <Notice>You have view-only access. Release, reverse and settle are for the Owner or Finance role.</Notice>}
        <div role="tablist" className="inline-flex w-fit flex-wrap rounded-xl border border-line bg-surface p-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cx('rounded-lg px-4 py-2 text-sm font-semibold', tab === t.id ? 'bg-primary text-on-primary' : 'text-ink-soft hover:text-ink')}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tab === 'ledger' && <RewardLedger canManage={canManage} />}
        {tab === 'tasks' && <TaskRewards canManage={canManage} />}
        {tab === 'referrals' && <Referrals canManage={canManage} />}
        {tab === 'settings' && <RewardSettingsForm canManage={canManage} />}
      </div>
    </>
  );
}
