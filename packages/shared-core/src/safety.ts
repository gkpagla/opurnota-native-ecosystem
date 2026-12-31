/**
 * Safety: session rating, report and block (GK platform rules, Safety/Legal + Guest + Listener).
 *
 * Pure rules shared by the Guest app, Listener app and Admin. The server re-checks every rule in
 * supabase/sandbox/migrations/20261215000000_safety_rating_report_block.sql; these copies give
 * instant feedback on the phone and keep the wording in one place.
 */

/** Same list as V3 growth.report_details and safety.report_categories(). */
export const REPORT_CATEGORIES = [
  'sexual_content',
  'harassment',
  'blackmail',
  'fraud',
  'unauthorized_recording',
  'illegal_activity',
  'other',
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export const REPORT_CATEGORY_LABELS: Record<ReportCategory, { bn: string; en: string }> = {
  sexual_content: { bn: 'যৌন কথা বা কনটেন্ট', en: 'Sexual service or content' },
  harassment: { bn: 'হয়রানি বা গালাগালি', en: 'Harassment or abuse' },
  blackmail: { bn: 'ব্ল্যাকমেইল বা হুমকি', en: 'Blackmail or threats' },
  fraud: { bn: 'প্রতারণা বা টাকা চাওয়া', en: 'Fraud or asking for money' },
  unauthorized_recording: { bn: 'অনুমতি ছাড়া রেকর্ড/স্ক্রিনশট', en: 'Unauthorized recording or screenshot' },
  illegal_activity: { bn: 'বেআইনি কাজ', en: 'Illegal activity' },
  other: { bn: 'অন্য কিছু', en: 'Other' },
};

export const SAFETY_RULES = {
  minStars: 1,
  maxStars: 5,
  /** Guest can rate a session up to 7 days after it ends. */
  ratingWindowMs: 7 * 24 * 60 * 60 * 1000,
  maxCommentLength: 500,
  maxReportDetailsLength: 1000,
  /** One report per person per 24 hours. */
  reportCooldownMs: 24 * 60 * 60 * 1000,
  /** Public average is shown only from this many ratings, so one rating cannot identify a Guest. */
  minRatingsForAverage: 3,
  /** Ratings at or below this count as "low" for admin review. */
  lowRatingStars: 2,
} as const;

export type SafetyRole = 'a' | 'b';
export type SessionKind = 'instant' | 'booking';
export type ReviewSignal = 'reports' | 'low_ratings' | 'listener_late' | 'listener_no_show' | 'listener_early_end';

export interface RatingInput {
  readonly stars: number;
  readonly comment?: string | null;
}

export interface RateableSession {
  readonly sessionKind: SessionKind;
  readonly sessionId: string;
  readonly listenerId: string;
  readonly endedAt: number;
  readonly connectedSeconds: number;
  readonly alreadyRated: boolean;
}

export type SafetyCheck = { ok: true } | { ok: false; error: string };

const fail = (error: string): SafetyCheck => ({ ok: false, error });
const OK: SafetyCheck = { ok: true };

export function isReportCategory(value: unknown): value is ReportCategory {
  return typeof value === 'string' && (REPORT_CATEGORIES as readonly string[]).includes(value);
}

/** Can this Guest rate this session now? Mirrors public.safety_rate_session(). */
export function canRateSession(
  session: RateableSession,
  ctx: { role: SafetyRole; now: number; blocked: boolean },
): SafetyCheck {
  if (ctx.role !== 'a') return fail('শুধু গেস্ট রেটিং দিতে পারেন।');
  if (session.connectedSeconds <= 0) return fail('সেশন কানেক্ট হয়নি, তাই রেটিং দেওয়া যাবে না।');
  if (session.alreadyRated) return fail('এই সেশনে রেটিং দেওয়া হয়ে গেছে।');
  if (ctx.now - session.endedAt >= SAFETY_RULES.ratingWindowMs) return fail('রেটিং দেওয়ার সময় (৭ দিন) শেষ।');
  if (ctx.blocked) return fail('এই সেশনে রেটিং দেওয়া যাবে না।');
  return OK;
}

export function validateRating(input: RatingInput): SafetyCheck {
  if (!Number.isInteger(input.stars) || input.stars < SAFETY_RULES.minStars || input.stars > SAFETY_RULES.maxStars) {
    return fail('১ থেকে ৫ স্টার বেছে নিন।');
  }
  if ((input.comment?.trim().length ?? 0) > SAFETY_RULES.maxCommentLength) return fail('মন্তব্য ৫০০ অক্ষরের মধ্যে লিখুন।');
  return OK;
}

export interface ReportInput {
  readonly reporterId: string;
  readonly reporterRole: SafetyRole;
  readonly reportedId: string;
  readonly reportedRole: SafetyRole | 'admin';
  readonly category: string;
  readonly details?: string | null;
  /** Time of this reporter's last report against the same person, if any. */
  readonly lastReportAt?: number | null;
}

/** Mirrors public.safety_report_user(). Guests report Listeners, Listeners report Guests. */
export function validateReport(input: ReportInput, now: number): SafetyCheck {
  if (input.reporterId === input.reportedId || input.reportedRole === 'admin' || input.reportedRole === input.reporterRole) {
    return fail('এই ব্যবহারকারীকে রিপোর্ট করা যাবে না।');
  }
  if (!isReportCategory(input.category)) return fail('রিপোর্টের কারণ বেছে নিন।');
  const details = input.details?.trim() ?? '';
  if (input.category === 'other' && !details) return fail('"অন্য কিছু" হলে বিস্তারিত লিখুন।');
  if (details.length > SAFETY_RULES.maxReportDetailsLength) return fail('বিস্তারিত ১০০০ অক্ষরের মধ্যে লিখুন।');
  if (input.lastReportAt != null && now - input.lastReportAt < SAFETY_RULES.reportCooldownMs) {
    return fail('আজ এই ব্যবহারকারীকে আগেই রিপোর্ট করেছেন। আমরা দেখছি।');
  }
  return OK;
}

/** Text stored in live public.reports.reason (same format as the server). */
export function liveReportReason(category: ReportCategory, details?: string | null): string {
  const extra = details?.trim();
  return (extra ? `${category}: ${extra}` : category).slice(0, 1000);
}

// ---- Block ------------------------------------------------------------------------------------

export interface BlockEdge {
  readonly blockerId: string;
  readonly blockedId: string;
}

/** True if either side blocked the other. Direction is never shown to the blocked person. */
export function isBlockedPair(blocks: readonly BlockEdge[], a: string, b: string): boolean {
  return blocks.some((x) => (x.blockerId === a && x.blockedId === b) || (x.blockerId === b && x.blockedId === a));
}

/** Removes people in a blocked pair with `viewerId` (listener list, booking slots, history actions). */
export function withoutBlocked<T>(items: readonly T[], viewerId: string, blocks: readonly BlockEdge[], idOf: (item: T) => string): T[] {
  return items.filter((item) => !isBlockedPair(blocks, viewerId, idOf(item)));
}

// ---- Rating summary ---------------------------------------------------------------------------

export interface RatingRow {
  readonly stars: number;
  readonly hidden?: boolean;
}

/** Public Listener rating: average hidden until 3 visible ratings. Mirrors safety_listener_rating(). */
export function ratingSummary(rows: readonly RatingRow[]): { average: number | null; total: number } {
  const visible = rows.filter((r) => !r.hidden);
  const total = visible.length;
  if (total < SAFETY_RULES.minRatingsForAverage) return { average: null, total };
  const avg = visible.reduce((sum, r) => sum + r.stars, 0) / total;
  return { average: Math.round(avg * 10) / 10, total };
}

// ---- Admin review ("repeated" late / no-show / early-end / reports) ----------------------------

export interface ReviewThreshold {
  readonly signal: ReviewSignal;
  readonly minCount: number;
  readonly windowDays: number;
}

/** Starting defaults; Admin changes them in the admin panel (stored in safety.review_thresholds). */
export const DEFAULT_REVIEW_THRESHOLDS: readonly ReviewThreshold[] = [
  { signal: 'reports', minCount: 3, windowDays: 30 },
  { signal: 'low_ratings', minCount: 3, windowDays: 30 },
  { signal: 'listener_late', minCount: 3, windowDays: 30 },
  { signal: 'listener_no_show', minCount: 2, windowDays: 30 },
  { signal: 'listener_early_end', minCount: 3, windowDays: 30 },
];

export interface ReviewEvent {
  readonly signal: ReviewSignal;
  readonly at: number;
  /** For reports: the reporter. Reports count distinct people, other signals count events. */
  readonly from?: string;
  readonly voided?: boolean;
}

/** Signals over threshold for one user. Mirrors public.admin_safety_review_queue(). */
export function flaggedSignals(
  events: readonly ReviewEvent[],
  now: number,
  thresholds: readonly ReviewThreshold[] = DEFAULT_REVIEW_THRESHOLDS,
): ReviewSignal[] {
  const out: ReviewSignal[] = [];
  for (const t of thresholds) {
    const since = now - t.windowDays * 86_400_000;
    const inWindow = events.filter((e) => e.signal === t.signal && !e.voided && e.at > since);
    const n = t.signal === 'reports' ? new Set(inWindow.map((e) => e.from ?? '')).size : inWindow.length;
    if (n >= t.minCount) out.push(t.signal);
  }
  return out.sort();
}

export const REVIEW_SIGNAL_LABELS: Record<ReviewSignal, string> = {
  reports: 'Report',
  low_ratings: 'Low rating (1-2★)',
  listener_late: 'Late join',
  listener_no_show: 'No-show',
  listener_early_end: 'Early end',
};
