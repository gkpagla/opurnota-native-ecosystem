'use client';

import { useMemo, useState } from 'react';
import { useKeptState } from '../lib/nav';
import {
  ADMIN_GROWTH_MODULES_V3,
  LISTENER_ACHIEVEMENT_TIERS,
  SERVICE_CATEGORIES_V3,
  calculateMarketingProfitProtection,
  evaluateCampaignBudget,
  taka,
} from '@opurnota/shared-core';

type SectionTab = 'categories' | 'profit_guard' | 'modules' | 'tiers';

/**
 * Master Admin — Growth, Marketing & Service Category Control Panel (Strategy V3).
 * Safe sandbox preview mode by default; zero live financial or production DB mutations.
 */
export function AdminGrowthMarketingPanel() {
  const [tab, setTab] = useKeptState<SectionTab>('tab', 'categories');
  const [enabledCategories, setEnabledCategories] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(SERVICE_CATEGORIES_V3.map((c) => [c.id, c.defaultEnabled])),
  );
  const [maxCategoriesPerListener, setMaxCategoriesPerListener] = useState(5);
  const [campaignsActive, setCampaignsActive] = useState(false);

  // Interactive Profit Protection simulator (Section 07)
  const [guestUsageTaka, setGuestUsageTaka] = useState(500);
  const [listenerEarningsTaka, setListenerEarningsTaka] = useState(250);
  const [directExpenseTaka, setDirectExpenseTaka] = useState(50);
  const [refundsTaka, setRefundsTaka] = useState(0);
  const [rewardCapPercent, setRewardCapPercent] = useState(20);

  // Prepaid monthly budget guard (Section 07)
  const [monthlyBudgetTaka, setMonthlyBudgetTaka] = useState(10000);
  const [spentTaka, setSpentTaka] = useState(2500);
  const [reservedTaka, setReservedTaka] = useState(1500);

  const profitResult = useMemo(
    () =>
      calculateMarketingProfitProtection({
        guestPaidUsagePaisa: Math.round(guestUsageTaka * 100),
        listenerEarningsPaisa: Math.round(listenerEarningsTaka * 100),
        directServiceExpensesPaisa: Math.round(directExpenseTaka * 100),
        applicableRefundsPaisa: Math.round(refundsTaka * 100),
        rewardCapPercent,
      }),
    [guestUsageTaka, listenerEarningsTaka, directExpenseTaka, refundsTaka, rewardCapPercent],
  );

  const budgetResult = useMemo(
    () =>
      evaluateCampaignBudget(
        {
          monthlyLimitPaisa: Math.round(monthlyBudgetTaka * 100),
          spentPaisa: Math.round(spentTaka * 100),
          reservedForAcceptedTasksPaisa: Math.round(reservedTaka * 100),
        },
        profitResult.maxMarketingRewardPaisa,
      ),
    [monthlyBudgetTaka, spentTaka, reservedTaka, profitResult.maxMarketingRewardPaisa],
  );

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Growth, marketing and service category control (V3)</h2>
          <p className="mt-1 text-xs text-slate-600">
            Manage category on/off, profit protection formula, prepaid budget guard and 20 growth modules from here.
          </p>
        </div>
        <button
          type="button"
          aria-pressed={campaignsActive}
          onClick={() => setCampaignsActive((v) => !v)}
          className={`min-h-10 rounded-xl px-4 text-xs font-bold ${
            campaignsActive
              ? 'bg-emerald-600 text-white'
              : 'border border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          {campaignsActive ? 'Campaign on (sandbox)' : 'Campaign off (safe default)'}
        </button>
      </header>

      <nav aria-label="Growth section" className="flex flex-wrap gap-2">
        {(
          [
            ['categories', 'Service categories (13+)'],
            ['profit_guard', 'Profit protection and budget'],
            ['modules', '20 growth modules'],
            ['tiers', 'Listener achievement level'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={`min-h-10 rounded-xl border px-3.5 text-xs font-bold ${
              tab === id
                ? 'border-indigo-950 bg-indigo-950 text-white'
                : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === 'categories' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Session category manager</h3>
              <p className="text-xs text-slate-600">
                Active categories appear on Listener profiles and in the Guest’s Listener search filter.
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              Listener maximum categories
              <input
                type="number"
                min={1}
                max={13}
                value={maxCategoriesPerListener}
                onChange={(e) => setMaxCategoriesPerListener(Math.max(1, Math.min(13, Number(e.target.value) || 1)))}
                className="w-16 rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
              />
            </label>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2">
            {SERVICE_CATEGORIES_V3.map((category) => {
              const active = Boolean(enabledCategories[category.id]);
              return (
                <li
                  key={category.id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900">{category.labelBn}</p>
                    <p className="text-[11px] font-medium text-slate-500">{category.labelEn}</p>
                    <p className="mt-1 text-xs text-slate-600">{category.descriptionBn}</p>
                  </div>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setEnabledCategories((prev) => ({ ...prev, [category.id]: !active }))
                    }
                    className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-bold ${
                      active ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {active ? 'On' : 'Off'}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {tab === 'profit_guard' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Marketing profit protection calculator</h3>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                Referred Guest cost (৳)
                <input type="number" min={0} value={guestUsageTaka} onChange={(e) => setGuestUsageTaka(Number(e.target.value) || 0)} className="min-h-9 rounded-lg border px-2.5 text-sm" />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                Listener earnings (৳)
                <input type="number" min={0} value={listenerEarningsTaka} onChange={(e) => setListenerEarningsTaka(Number(e.target.value) || 0)} className="min-h-9 rounded-lg border px-2.5 text-sm" />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                Direct operating cost (৳)
                <input type="number" min={0} value={directExpenseTaka} onChange={(e) => setDirectExpenseTaka(Number(e.target.value) || 0)} className="min-h-9 rounded-lg border px-2.5 text-sm" />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                Refund (৳)
                <input type="number" min={0} value={refundsTaka} onChange={(e) => setRefundsTaka(Number(e.target.value) || 0)} className="min-h-9 rounded-lg border px-2.5 text-sm" />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-700 sm:col-span-2">
                Maximum marketing reward cap (%)
                <input type="number" min={0} max={35} value={rewardCapPercent} onChange={(e) => setRewardCapPercent(Number(e.target.value) || 0)} className="min-h-9 rounded-lg border px-2.5 text-sm" />
              </label>
            </div>
            <dl className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-xs">
              <div>
                <dt className="text-slate-500">Eligible contribution</dt>
                <dd className="mt-1 text-sm font-bold text-slate-900">{taka(profitResult.eligibleContributionPaisa)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Maximum reward ({rewardCapPercent}%)</dt>
                <dd className="mt-1 text-sm font-bold text-emerald-700">{taka(profitResult.maxMarketingRewardPaisa)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Platform remainder</dt>
                <dd className="mt-1 text-sm font-bold text-indigo-900">{taka(profitResult.remainingContributionPaisa)}</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Prepaid monthly budget and auto-pause guard</h3>
            <div className="grid gap-2.5 sm:grid-cols-3">
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                Monthly limit (৳)
                <input type="number" min={0} value={monthlyBudgetTaka} onChange={(e) => setMonthlyBudgetTaka(Number(e.target.value) || 0)} className="min-h-9 rounded-lg border px-2.5 text-sm" />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                Spent (৳)
                <input type="number" min={0} value={spentTaka} onChange={(e) => setSpentTaka(Number(e.target.value) || 0)} className="min-h-9 rounded-lg border px-2.5 text-sm" />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                Reserve on accepted tasks (৳)
                <input type="number" min={0} value={reservedTaka} onChange={(e) => setReservedTaka(Number(e.target.value) || 0)} className="min-h-9 rounded-lg border px-2.5 text-sm" />
              </label>
            </div>
            <div className="rounded-xl bg-slate-50 p-3.5 text-xs space-y-1">
              <p className="font-bold text-slate-900">
                Remaining budget for new tasks: {taka(budgetResult.availableForNewTasksPaisa)}
              </p>
              <p className={budgetResult.shouldAutoPauseNewTasks ? 'font-bold text-rose-700' : 'text-emerald-800'}>
                {budgetResult.shouldAutoPauseNewTasks
                  ? 'Budget limit reached — new paid tasks will auto-pause (payments reserved for accepted valid tasks are protected).'
                  : 'Budget active — safe to keep approving new tasks.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === 'modules' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900">Master admin growth and marketing (20 modules)</h3>
          <ul className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {ADMIN_GROWTH_MODULES_V3.map((mod, idx) => (
              <li key={mod.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <span className="text-[11px] font-bold text-indigo-700">#{idx + 1} · {mod.group}</span>
                <p className="mt-1 text-xs font-bold text-slate-900">{mod.labelBn}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'tiers' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900">Listener achievement level (core earnings are marketing-neutral)</h3>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {LISTENER_ACHIEVEMENT_TIERS.map((tier) => (
              <li key={tier.level} className="rounded-xl border border-slate-200 p-4 space-y-1.5">
                <strong className="text-sm text-slate-900">{tier.labelBn} ({tier.level})</strong>
                <p className="text-xs text-slate-600">{tier.qualificationBn}</p>
                <p className="text-[11px] text-slate-500">
                  Minimum session: {tier.minCompletedSessions} · positive feedback: {tier.minPositiveFeedbackPercent}%+
                </p>
                <p className="text-xs text-teal-800">{tier.benefitsBn.join(' · ')}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
