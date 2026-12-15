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
  { id: 'ledger', label: "পুরস্কার" },
  { id: 'tasks', label: "কাজ" },
  { id: 'referrals', label: "রেফারেল" },
  { id: 'settings', label: "সেটিংস" },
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
        title="পুরস্কার ও রেফারেল"
        description="কাজ ও রেফারেলের পুরস্কার আলাদা ব্যালেন্সে অপেক্ষমাণ থাকে। অপেক্ষার সময় শেষ হলে একবার মূল ওয়ালেটে যায়। প্রতিটি পরিবর্তনের কারণ নিরীক্ষা লগে লেখা হয়।"
      />
      <div className="grid gap-4">
        <Notice tone="primary">
          Cash পুরস্কার আর রেফারেল পুরস্কার ফিচার সেটিং এখনও বন্ধ অবস্থায় লক করা. ফিচার সেটিং চালু না হলে ছেড়ে দিন কোনো টাকা পাঠাবে না. লাইভ-এ চালু করার আগে GK পরীক্ষা করবেন.
        </Notice>
        {!canManage && <Notice>আপনার শুধু দেখার অনুমতি আছে. ছেড়ে দিন, ফিরিয়ে দিন, নিষ্পত্তি করুন মালিক বা অর্থ বিভাগ ভূমিকার কাজ.</Notice>}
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
