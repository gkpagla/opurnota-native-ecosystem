'use client';

import { useMemo, useState } from 'react';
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
  const [tab, setTab] = useState<SectionTab>('categories');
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
          <h2 className="text-lg font-bold text-slate-900">গ্রোথ, মার্কেটিং ও সার্ভিস ক্যাটাগরি কন্ট্রোল (V3)</h2>
          <p className="mt-1 text-xs text-slate-600">
            ক্যাটাগরি চালু/বন্ধ, প্রফিট প্রটেকশন ফর্মুলা, প্রিপেইড বাজেট গার্ড ও ২০টি গ্রোথ মডিউল এখান থেকে পরিচালনা করুন।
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
          {campaignsActive ? 'ক্যাম্পেইন চালু (স্যান্ডবক্স)' : 'ক্যাম্পেইন বন্ধ (ডিফল্ট সেফ)'}
        </button>
      </header>

      <nav aria-label="গ্রোথ সেকশন" className="flex flex-wrap gap-2">
        {(
          [
            ['categories', 'সার্ভিস ক্যাটাগরি (১৩+)'],
            ['profit_guard', 'প্রফিট প্রটেকশন ও বাজেট'],
            ['modules', '২০টি গ্রোথ মডিউল'],
            ['tiers', 'শ্রোতা অ্যাচিভমেন্ট লেভেল'],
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
              <h3 className="text-sm font-bold text-slate-900">সেশন ক্যাটাগরি ম্যানেজার</h3>
              <p className="text-xs text-slate-600">
                সক্রিয় ক্যাটাগরিগুলো শ্রোতার প্রোফাইলে এবং অতিথির শ্রোতা খোঁজার ফিল্টারে দেখাবে।
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              শ্রোতা সর্বোচ্চ ক্যাটাগরি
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
                    {active ? 'চালু' : 'বন্ধ'}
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
            <h3 className="text-sm font-bold text-slate-900">মার্কেটিং প্রফিট প্রটেকশন ক্যালকুলেটর</h3>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                রেফার্ড অতিথি খরচ (৳)
                <input type="number" min={0} value={guestUsageTaka} onChange={(e) => setGuestUsageTaka(Number(e.target.value) || 0)} className="min-h-9 rounded-lg border px-2.5 text-sm" />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                শ্রোতার আয় (৳)
                <input type="number" min={0} value={listenerEarningsTaka} onChange={(e) => setListenerEarningsTaka(Number(e.target.value) || 0)} className="min-h-9 rounded-lg border px-2.5 text-sm" />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                ডাইরেক্ট অপারেটিং খরচ (৳)
                <input type="number" min={0} value={directExpenseTaka} onChange={(e) => setDirectExpenseTaka(Number(e.target.value) || 0)} className="min-h-9 rounded-lg border px-2.5 text-sm" />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                রিফান্ড (৳)
                <input type="number" min={0} value={refundsTaka} onChange={(e) => setRefundsTaka(Number(e.target.value) || 0)} className="min-h-9 rounded-lg border px-2.5 text-sm" />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-700 sm:col-span-2">
                সর্বোচ্চ মার্কেটিং রিওয়ার্ড ক্যাপ (%)
                <input type="number" min={0} max={35} value={rewardCapPercent} onChange={(e) => setRewardCapPercent(Number(e.target.value) || 0)} className="min-h-9 rounded-lg border px-2.5 text-sm" />
              </label>
            </div>
            <dl className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-xs">
              <div>
                <dt className="text-slate-500">যোগ্য কন্ট্রিবিউশন</dt>
                <dd className="mt-1 text-sm font-bold text-slate-900">{taka(profitResult.eligibleContributionPaisa)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">সর্বোচ্চ রিওয়ার্ড ({rewardCapPercent}%)</dt>
                <dd className="mt-1 text-sm font-bold text-emerald-700">{taka(profitResult.maxMarketingRewardPaisa)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">প্ল্যাটফর্ম অবশিষ্ট</dt>
                <dd className="mt-1 text-sm font-bold text-indigo-900">{taka(profitResult.remainingContributionPaisa)}</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">প্রিপেইড মাসিক বাজেট ও অটো-পজ গার্ড</h3>
            <div className="grid gap-2.5 sm:grid-cols-3">
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                মাসিক লিমিট (৳)
                <input type="number" min={0} value={monthlyBudgetTaka} onChange={(e) => setMonthlyBudgetTaka(Number(e.target.value) || 0)} className="min-h-9 rounded-lg border px-2.5 text-sm" />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                খরচ হয়েছে (৳)
                <input type="number" min={0} value={spentTaka} onChange={(e) => setSpentTaka(Number(e.target.value) || 0)} className="min-h-9 rounded-lg border px-2.5 text-sm" />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                গৃহীত কাজে রিজার্ভ (৳)
                <input type="number" min={0} value={reservedTaka} onChange={(e) => setReservedTaka(Number(e.target.value) || 0)} className="min-h-9 rounded-lg border px-2.5 text-sm" />
              </label>
            </div>
            <div className="rounded-xl bg-slate-50 p-3.5 text-xs space-y-1">
              <p className="font-bold text-slate-900">
                নতুন কাজের জন্য অবশিষ্ট বাজেট: {taka(budgetResult.availableForNewTasksPaisa)}
              </p>
              <p className={budgetResult.shouldAutoPauseNewTasks ? 'font-bold text-rose-700' : 'text-emerald-800'}>
                {budgetResult.shouldAutoPauseNewTasks
                  ? 'বাজেট সীমা শেষ — নতুন পেইড কাজ অটো-পজ হবে (গৃহীত বৈধ কাজের পেমেন্ট রিজার্ভ সুরক্ষিত)।'
                  : 'বাজেট সক্রিয় — নতুন অনুমোদিত কাজ চালু রাখা নিরাপদ।'}
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === 'modules' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900">মাস্টার অ্যাডমিন গ্রোথ ও মার্কেটিং (২০টি মডিউল)</h3>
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
          <h3 className="text-sm font-bold text-slate-900">শ্রোতা অ্যাচিভমেন্ট লেভেল (কোর আয় মার্কেটিং-নিরপেক্ষ)</h3>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {LISTENER_ACHIEVEMENT_TIERS.map((tier) => (
              <li key={tier.level} className="rounded-xl border border-slate-200 p-4 space-y-1.5">
                <strong className="text-sm text-slate-900">{tier.labelBn} ({tier.level})</strong>
                <p className="text-xs text-slate-600">{tier.qualificationBn}</p>
                <p className="text-[11px] text-slate-500">
                  ন্যূনতম সেশন: {tier.minCompletedSessions} · ইতিবাচক ফিডব্যাক: {tier.minPositiveFeedbackPercent}%+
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
