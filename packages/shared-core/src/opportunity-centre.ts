/**
 * Sections 05, 06, 07, 08 — Opportunity Centre, Task Verification Engine,
 * Marketing Profit Protection, and Listener Achievement System.
 *
 * SAFEGUARDS:
 * - Strictly separate from live session billing (`cash_start_call`, `cash_end_call`, `cash_request`).
 * - All cash rewards default to OFF until Admin budget + backend verification RPCs are approved.
 * - No payout solely on screenshots; server-verified signals required.
 */

export type OpportunityTaskTrack =
  | 'guest_growth'
  | 'listener_growth'
  | 'guest_satisfaction'
  | 'creative_content'
  | 'personal_growth';

export type TaskSubmissionStatus =
  | 'available'
  | 'started'
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'appealed'
  | 'reward_credited';

export type TaskVerificationMethod =
  | 'server_referral_and_session'
  | 'server_onboarding_milestone'
  | 'server_satisfaction_metrics'
  | 'manual_content_review_with_consent'
  | 'automated_quiz_or_profile_check';

export interface OpportunityTaskDefinition {
  readonly id: string;
  readonly track: OpportunityTaskTrack;
  readonly titleBn: string;
  readonly instructionsBn: string;
  readonly rewardPaisa: number;
  readonly maxParticipants: number;
  readonly deadlineIso: string | null;
  readonly verificationMethod: TaskVerificationMethod;
  readonly requiresPaidDisclosure: boolean;
  readonly requiresCreatorUsageConsent: boolean;
  readonly allowScreenshotOnlyVerification: false;
  readonly active: boolean;
}

export interface OpportunityDashboardSummary {
  readonly todayTaskCount: number;
  readonly completedCount: number;
  readonly approvedEarningsPaisa: number;
  readonly pendingReviewPaisa: number;
}

export const OPPORTUNITY_TRACK_LABELS_BN: Record<OpportunityTaskTrack, string> = {
  guest_growth: 'অতিথি গ্রোথ কাজ',
  listener_growth: 'শ্রোতা গ্রোথ ও মেন্টরিং',
  guest_satisfaction: 'অতিথি সন্তুষ্টি ও মান',
  creative_content: 'সৃজনশীল কনটেন্ট',
  personal_growth: 'দক্ষতা ও প্রশিক্ষণ',
};

/** Valid state transitions for Section 06 Task Verification Engine */
const ALLOWED_TRANSITIONS: Record<TaskSubmissionStatus, readonly TaskSubmissionStatus[]> = {
  available: ['started'],
  started: ['submitted'],
  submitted: ['under_review', 'approved', 'rejected'],
  under_review: ['approved', 'rejected'],
  approved: ['reward_credited'],
  rejected: ['appealed'],
  appealed: ['under_review', 'approved', 'rejected'],
  reward_credited: [],
};

export function canTransitionTaskStatus(
  from: TaskSubmissionStatus,
  to: TaskSubmissionStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/**
 * Section 07 — Marketing Profit Protection Formula (integer paisa math — zero floating point drift).
 *
 * Eligible Contribution = Guest Paid Usage − Listener Earnings − Direct Service Expenses − Applicable Refunds
 * Maximum Marketing Reward = Positive Eligible Contribution × (rewardCapPercent / 100) [default 20%]
 */
export interface ProfitProtectionInput {
  readonly guestPaidUsagePaisa: number;
  readonly listenerEarningsPaisa: number;
  readonly directServiceExpensesPaisa: number;
  readonly applicableRefundsPaisa: number;
  readonly rewardCapPercent?: number;
  readonly proposedRewardPaisa?: number;
}

export interface ProfitProtectionResult {
  readonly eligibleContributionPaisa: number;
  readonly maxMarketingRewardPaisa: number;
  readonly approvedRewardPaisa: number;
  readonly remainingContributionPaisa: number;
  readonly withinProfitGuard: boolean;
}

export function calculateMarketingProfitProtection(
  input: ProfitProtectionInput,
): ProfitProtectionResult {
  const capPercent = Math.max(0, Math.min(50, Math.round(input.rewardCapPercent ?? 20)));
  const eligible =
    Math.round(input.guestPaidUsagePaisa) -
    Math.round(input.listenerEarningsPaisa) -
    Math.round(input.directServiceExpensesPaisa) -
    Math.round(input.applicableRefundsPaisa);

  const positiveEligible = Math.max(0, eligible);
  const maxReward = Math.floor((positiveEligible * capPercent) / 100);
  const proposed =
    typeof input.proposedRewardPaisa === 'number'
      ? Math.max(0, Math.round(input.proposedRewardPaisa))
      : maxReward;

  const approvedReward = Math.min(proposed, maxReward);
  const remainingContribution = eligible - approvedReward;

  return {
    eligibleContributionPaisa: eligible,
    maxMarketingRewardPaisa: maxReward,
    approvedRewardPaisa: approvedReward,
    remainingContributionPaisa: remainingContribution,
    withinProfitGuard: proposed <= maxReward && remainingContribution >= 0,
  };
}

/**
 * Section 07 — Prepaid Marketing Budget Guard.
 * Auto-pauses new paid tasks when available budget cannot cover reward,
 * while strictly preserving budget already reserved for accepted valid tasks.
 */
export interface CampaignBudgetState {
  readonly monthlyLimitPaisa: number;
  readonly spentPaisa: number;
  readonly reservedForAcceptedTasksPaisa: number;
}

export interface BudgetEvaluation {
  readonly availableForNewTasksPaisa: number;
  readonly shouldAutoPauseNewTasks: boolean;
  readonly canAcceptTask: boolean;
}

export function evaluateCampaignBudget(
  budget: CampaignBudgetState,
  nextTaskRewardPaisa: number,
): BudgetEvaluation {
  const available = Math.max(
    0,
    Math.round(budget.monthlyLimitPaisa) -
      Math.round(budget.spentPaisa) -
      Math.round(budget.reservedForAcceptedTasksPaisa),
  );
  const reward = Math.max(0, Math.round(nextTaskRewardPaisa));
  const canAcceptTask = reward === 0 || available >= reward;
  return {
    availableForNewTasksPaisa: available,
    shouldAutoPauseNewTasks: available <= 0 || !canAcceptTask,
    canAcceptTask,
  };
}

/** Section 08 — Listener Achievement System (Independent of core session availability/earnings) */
export type ListenerAchievementLevel =
  | 'starter'
  | 'rising'
  | 'silver'
  | 'gold'
  | 'platinum'
  | 'ambassador';

export interface AchievementTierDefinition {
  readonly level: ListenerAchievementLevel;
  readonly labelBn: string;
  readonly qualificationBn: string;
  readonly minCompletedSessions: number;
  readonly minPositiveFeedbackPercent: number;
  readonly benefitsBn: readonly string[];
  readonly coreEarningDependsOnMarketing: false;
}

export const LISTENER_ACHIEVEMENT_TIERS: readonly AchievementTierDefinition[] = [
  {
    level: 'starter',
    labelBn: 'স্টার্টার',
    qualificationBn: 'অনুমোদিত অনবোর্ডিং সম্পন্ন',
    minCompletedSessions: 0,
    minPositiveFeedbackPercent: 0,
    benefitsBn: ['প্রোফাইল ব্যাজ', 'প্রশিক্ষণ ও সেফটি গাইড অ্যাক্সেস'],
    coreEarningDependsOnMarketing: false,
  },
  {
    level: 'rising',
    labelBn: 'রাইজিং',
    qualificationBn: 'নিয়মিত ও নির্ভরযোগ্য সেশন সেবা',
    minCompletedSessions: 15,
    minPositiveFeedbackPercent: 80,
    benefitsBn: ['রাইজিং ব্যাজ', 'অতিরিক্ত পার্সোনাল গ্রোথ কাজ'],
    coreEarningDependsOnMarketing: false,
  },
  {
    level: 'silver',
    labelBn: 'সিলভার',
    qualificationBn: 'যাচাইকৃত মানসম্মত সেশন মাইলফলক',
    minCompletedSessions: 50,
    minPositiveFeedbackPercent: 85,
    benefitsBn: ['সিলভার ব্যাজ', 'বিশেষ কাজ অ্যাক্সেস', 'ট্রেনিং সার্টিফিকেট'],
    coreEarningDependsOnMarketing: false,
  },
  {
    level: 'gold',
    labelBn: 'গোল্ড',
    qualificationBn: 'অতিথি সন্তুষ্টি ও ধারাবাহিক গ্রোথ',
    minCompletedSessions: 150,
    minPositiveFeedbackPercent: 90,
    benefitsBn: ['গোল্ড ব্যাজ', 'মাসিক স্বীকৃতি', 'অতিরিক্ত ক্যাম্পেইন সুযোগ'],
    coreEarningDependsOnMarketing: false,
  },
  {
    level: 'platinum',
    labelBn: 'প্লাটিনাম',
    qualificationBn: 'দীর্ঘমেয়াদী পেশাদার পারফরম্যান্স',
    minCompletedSessions: 400,
    minPositiveFeedbackPercent: 93,
    benefitsBn: ['প্লাটিনাম ব্যাজ', 'পারফরম্যান্স বোনাস যোগ্যতা', 'মেন্টর সুযোগ'],
    coreEarningDependsOnMarketing: false,
  },
  {
    level: 'ambassador',
    labelBn: 'অ্যাম্বাসেডর',
    qualificationBn: 'অনুমোদিত মার্কেটিং ও মেন্টরিং নেতৃত্ব',
    minCompletedSessions: 600,
    minPositiveFeedbackPercent: 95,
    benefitsBn: ['অ্যাম্বাসেডর ব্যাজ', 'নতুন শ্রোতা মেন্টরশিপ', 'বিশেষ ব্র্যান্ড ক্যাম্পেইন'],
    coreEarningDependsOnMarketing: false,
  },
] as const;

/** Section 09 — Complete 20-module Master Admin Growth & Marketing registry */
export const ADMIN_GROWTH_MODULES_V3 = [
  { id: 'task_creator', labelBn: 'টাস্ক ক্রিয়েটর', group: 'tasks' },
  { id: 'campaign_manager', labelBn: 'ক্যাম্পেইন ম্যানেজার', group: 'campaigns' },
  { id: 'guest_acquisition', labelBn: 'অতিথি অ্যাকুইজিশন', group: 'acquisition' },
  { id: 'listener_acquisition', labelBn: 'শ্রোতা অ্যাকুইজিশন', group: 'acquisition' },
  { id: 'referral_verification', labelBn: 'রেফারেল যাচাইকরণ', group: 'verification' },
  { id: 'marketing_budget', labelBn: 'মার্কেটিং বাজেট', group: 'budget' },
  { id: 'reward_rate_settings', labelBn: 'রিওয়ার্ড রেট সেটিংস', group: 'budget' },
  { id: 'proof_review', labelBn: 'প্রুফ রিভিউ কিউ', group: 'verification' },
  { id: 'fraud_review', labelBn: 'ফ্রড ও ডুপ্লিকেট রিভিউ', group: 'verification' },
  { id: 'content_approval', labelBn: 'কনটেন্ট ও কনসেন্ট অনুমোদন', group: 'verification' },
  { id: 'ambassador_management', labelBn: 'অ্যাম্বাসেডর ম্যানেজমেন্ট', group: 'acquisition' },
  { id: 'task_payment_ledger', labelBn: 'টাস্ক পেমেন্ট লেজার', group: 'budget' },
  { id: 'campaign_profit_report', labelBn: 'ক্যাম্পেইন প্রফিট রিপোর্ট', group: 'analytics' },
  { id: 'customer_acquisition_cost', labelBn: 'কাস্টমার অ্যাকুইজিশন কস্ট (CAC)', group: 'analytics' },
  { id: 'returning_guest_report', labelBn: 'রিটার্নিং গেস্ট রিপোর্ট', group: 'analytics' },
  { id: 'task_completion_analytics', labelBn: 'টাস্ক সম্পন্ন অ্যানালিটিক্স', group: 'analytics' },
  { id: 'marketing_roi', labelBn: 'মার্কেটিং ROI', group: 'analytics' },
  { id: 'campaign_toggle', labelBn: 'ক্যাম্পেইন চালু/বন্ধ (ON/OFF)', group: 'campaigns' },
  { id: 'reward_reversal_history', labelBn: 'রিওয়ার্ড রিভার্সাল ইতিহাস', group: 'budget' },
  { id: 'monthly_budget_limit', labelBn: 'মাসিক বাজেট লিমিট ও অটো-পজ', group: 'budget' },
] as const;
