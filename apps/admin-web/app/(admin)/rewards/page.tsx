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
  { id: 'ledger', label: 'Rewards' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'referrals', label: 'Referrals' },
  { id: 'settings', label: 'Settings' },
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
        title="Rewards & Referrals"
        description="Task ar referral reward alada reward balance-e held thake. Hold shesh hole ekbar main wallet-e jay. Shob change-e karon lage, audit log-e jay."
      />
      <div className="grid gap-4">
        <Notice tone="primary">
          Cash reward ar referral reward flag ekhono locked OFF. Flag ON na hole release kono taka pathabe na. Live-e chalu korar age GK test korben.
        </Notice>
        {!canManage && <Notice>Apnar shudhu dekhar permission ache. Release, reverse, settle Owner ba Finance role-er kaj.</Notice>}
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
