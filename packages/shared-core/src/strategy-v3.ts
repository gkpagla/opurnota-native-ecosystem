import { taka } from './money';
import type { CallMedia, CashRate, OnlineListener } from './types';

/** Section 01 — Brand Identity */
export const BRAND_IDENTITY_V3 = {
  businessCategory: 'Human Connection, Friendly Conversation & Emotional Wellbeing Platform',
  brandNameBn: 'অপূর্ণতা',
  taglineBn: 'অপূর্ণতা — মন খুলে কথা বলার আপন জায়গা।',
  aboutUsBn:
    'অপূর্ণতা একটি অনলাইন সেবামূলক প্ল্যাটফর্ম, যেখানে মানুষ দৈনন্দিন জীবনের গল্প, অনুভূতি, আনন্দ, একাকিত্ব ও মনের কথাগুলো একজন মনোযোগী শ্রোতার সঙ্গে ভাগ করে নিতে পারেন। আমাদের উদ্দেশ্য সম্মানজনক ও বন্ধুত্বপূর্ণ কথোপকথনের মাধ্যমে মানুষকে মানসিক স্বস্তি অনুভব করতে সহায়তা করা।',
  nonMedicalDisclaimerBn:
    'অপূর্ণতা কোনো চিকিৎসা, মনোরোগ নির্ণয়, পেশাদার থেরাপি, ডেটিং বা যৌনসেবা প্রদান করে না।',
} as const;

/** Section 10 — Strict Community & Sexual Content Policy */
export const COMMUNITY_SAFETY_POLICY_V3 = {
  titleBn: 'শালীনতা ও নিরাপদ ব্যবহারের নীতিমালা',
  paragraphsBn: [
    'অপূর্ণতা একটি সম্মানজনক ও বন্ধুত্বপূর্ণ কথোপকথনভিত্তিক সেবামূলক প্ল্যাটফর্ম।',
    'এখানে যৌন উদ্দেশ্যপ্রণোদিত কথোপকথন, অশ্লীল আচরণ, নগ্নতা প্রদর্শন, যৌনসেবার প্রস্তাব, যৌন হয়রানি, অনৈতিক কার্যকলাপ, ব্ল্যাকমেইল এবং ব্যক্তিগত তথ্যের অপব্যবহার সম্পূর্ণ নিষিদ্ধ।',
    'কোনো ব্যবহারকারীকে অনিচ্ছাকৃত কথোপকথন চালিয়ে যেতে বাধ্য করা যাবে না।',
    'নীতিমালা লঙ্ঘনের অভিযোগ যাচাই সাপেক্ষে সংশ্লিষ্ট অ্যাকাউন্ট সীমিত, সাময়িক স্থগিত অথবা স্থায়ীভাবে বন্ধ করা হতে পারে।',
  ],
  sessionShortReminderBn:
    'সম্মানজনক কথোপকথন বজায় রাখুন। প্রয়োজনে যেকোনো সময় সেশন শেষ করতে পারবেন।',
  placements: [
    'registration_consent',
    'guest_terms',
    'listener_agreement',
    'first_session_onboarding',
    'safety_centre',
    'report_screen',
    'profile_settings',
    'website_footer',
    'apk_download_page',
  ] as const,
} as const;

/** Section 02 — Professional Session Terminology (UI layer only; technical/permission docs stay accurate) */
export const SESSION_TERMINOLOGY_V3 = {
  audioCall: { en: 'Audio Session', bn: 'অডিও সেশন' },
  videoCall: { en: 'Video Session', bn: 'ভিডিও সেশন' },
  callNow: { en: 'Start Session', bn: 'সেশন শুরু করুন' },
  incomingCall: { en: 'Incoming Session', bn: 'ইনকামিং সেশন' },
  receiveCall: { en: 'Accept Session', bn: 'সেশন গ্রহণ করুন' },
  callHistory: { en: 'Session History', bn: 'সেশন ইতিহাস' },
  callRate: { en: 'Session Fee', bn: 'সেশন ফি' },
  callDuration: { en: 'Session Duration', bn: 'সেশন সময়কাল' },
  callIncome: { en: 'Session Earnings', bn: 'সেশন আয়' },
  endCall: { en: 'End Session', bn: 'সেশন শেষ করুন' },
  missedCall: { en: 'Missed Session', bn: 'মিসড সেশন' },
  busy: { en: 'In Session', bn: 'সেশনে ব্যস্ত' },
  online: { en: 'Available', bn: 'প্রস্তুত আছেন' },
  offline: { en: 'Unavailable', bn: 'অপ্রস্তুত' },
  callReport: { en: 'Session Report', bn: 'সেশন রিপোর্ট' },
  callBooking: { en: 'Session Booking', bn: 'সেশন বুকিং' },
  caller: { en: 'Guest', bn: 'অতিথি' },
  waitingRoom: { en: 'Opportunity Centre', bn: 'অপরচুনিটি সেন্টার' },
  commission: { en: 'Platform Service Share', bn: 'প্ল্যাটফর্ম সার্ভিস শেয়ার' },
  withdrawal: { en: 'Earnings Withdrawal', bn: 'আয় উত্তোলন' },
} as const;

/** Section 03 — Service Categories (Listener Profile Tags + Guest Discovery Filter) */
export interface ServiceCategory {
  readonly id: string;
  readonly labelBn: string;
  readonly labelEn: string;
  readonly descriptionBn: string;
  readonly defaultEnabled: boolean;
  readonly supportsScheduledOnly?: boolean;
}

export const SERVICE_CATEGORIES_V3: readonly ServiceCategory[] = [
  {
    id: 'friendly_talk',
    labelBn: 'ফ্রেন্ডলি টক সেশন',
    labelEn: 'Friendly Talk Session',
    descriptionBn: 'সহজ, আন্তরিক ও বন্ধুত্বপূর্ণ আলাপচারিতা',
    defaultEnabled: true,
  },
  {
    id: 'mon_khule_bolun',
    labelBn: 'মন খুলে বলুন',
    labelEn: 'Open Heart Conversation',
    descriptionBn: 'মনের জমে থাকা কথা নির্দ্বিধায় ভাগ করে নিন',
    defaultEnabled: true,
  },
  {
    id: 'probasher_golpo',
    labelBn: 'প্রবাসের গল্প',
    labelEn: 'Expat & Diaspora Stories',
    descriptionBn: 'প্রবাস জীবনের অনুভূতি, স্মৃতি ও দৈনন্দিন গল্প',
    defaultEnabled: true,
  },
  {
    id: 'diner_golpo',
    labelBn: 'দিনের গল্প',
    labelEn: 'Daily Life Stories',
    descriptionBn: 'সারাদিনের ভালো-মন্দ অভিজ্ঞতা শেয়ার করুন',
    defaultEnabled: true,
  },
  {
    id: 'anondo_bhagabhagi',
    labelBn: 'আনন্দ ভাগাভাগি',
    labelEn: 'Share Happiness',
    descriptionBn: 'জীবনের ছোট-বড় খুশির মুহূর্ত একসাথে উদযাপন',
    defaultEnabled: true,
  },
  {
    id: 'ekakitter_shongi',
    labelBn: 'একাকিত্বের সঙ্গী',
    labelEn: 'Companionship for Loneliness',
    descriptionBn: 'নীরব সময়ে একজন মনোযোগী শ্রোতার সঙ্গ',
    defaultEnabled: true,
  },
  {
    id: 'jiboner_oviggota',
    labelBn: 'জীবনের অভিজ্ঞতা',
    labelEn: 'Life Experiences',
    descriptionBn: 'বাস্তব জীবনের শেখা ও অভিজ্ঞতা বিনিময়',
    defaultEnabled: true,
  },
  {
    id: 'onupreronamulok',
    labelBn: 'অনুপ্রেরণামূলক আলোচনা',
    labelEn: 'Motivational Discussion',
    descriptionBn: 'ইতিবাচক চিন্তা ও এগিয়ে যাওয়ার অনুপ্রেরণা',
    defaultEnabled: true,
  },
  {
    id: 'study_career',
    labelBn: 'পড়াশোনা ও ক্যারিয়ার আলোচনা',
    labelEn: 'Study & Career Talk',
    descriptionBn: 'পড়াশোনা, লক্ষ্য ও ক্যারিয়ার ভাবনা নিয়ে আলোচনা',
    defaultEnabled: true,
  },
  {
    id: 'hobby_interest',
    labelBn: 'শখ ও আগ্রহ',
    labelEn: 'Hobbies & Interests',
    descriptionBn: 'ভ্রমণ, রান্না, খেলাধুলা বা প্রিয় শখ নিয়ে গল্প',
    defaultEnabled: true,
  },
  {
    id: 'books_cinema_culture',
    labelBn: 'বই, সিনেমা ও সংস্কৃতি',
    labelEn: 'Books, Cinema & Culture',
    descriptionBn: 'পছন্দের বই, গান, নাটক ও সিনেমা নিয়ে আড্ডা',
    defaultEnabled: true,
  },
  {
    id: 'language_practice',
    labelBn: 'ল্যাঙ্গুয়েজ প্র্যাকটিস সেশন',
    labelEn: 'Language Practice Session',
    descriptionBn: 'কথোপকথনের মাধ্যমে বাংলা বা ইংরেজি চর্চা',
    defaultEnabled: true,
  },
  {
    id: 'scheduled_friendly',
    labelBn: 'শিডিউলড ফ্রেন্ডলি সেশন',
    labelEn: 'Scheduled Friendly Session',
    descriptionBn: 'নির্ধারিত সময়ে আগে থেকে বুক করা সেশন',
    defaultEnabled: true,
    supportsScheduledOnly: true,
  },
] as const;

export type ServiceCategoryId = (typeof SERVICE_CATEGORIES_V3)[number]['id'];

export interface ListenerCategoryProfile {
  readonly userId: string;
  readonly selectedCategoryIds: readonly string[];
  readonly primaryCategoryId: string | null;
  readonly languages: readonly ('bn' | 'en')[];
  readonly bioSnippet?: string;
}

export interface DiscoverableListener extends OnlineListener {
  readonly categoryIds?: readonly string[];
  readonly primaryCategoryId?: string | null;
  readonly languages?: readonly ('bn' | 'en')[];
  readonly achievementTier?: 'starter' | 'rising' | 'silver' | 'gold' | 'platinum' | 'ambassador';
  readonly isVerified?: boolean;
  readonly bioSnippet?: string;
  readonly completedSessions?: number;
}

const PHONE_OR_LINK_IN_BIO = /(?:01\d{9}|\+880\d{10}|https?:\/\/|wa\.me|t\.me|facebook\.com|instagram\.com|@[a-z0-9_]{3,})/i;

/**
 * Validates Listener "About Me" bio for length and privacy safety
 * (prevents personal phone numbers or off-platform social handles inside public bio).
 */
export function validateListenerBio(
  raw: string,
  maxLength = 240,
): { valid: boolean; cleaned: string; errorBn?: string } {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (cleaned.length > maxLength) {
    return {
      valid: false,
      cleaned: cleaned.slice(0, maxLength),
      errorBn: `নিজের সম্পর্কে সর্বোচ্চ ${maxLength} অক্ষরের মধ্যে লিখুন।`,
    };
  }
  if (PHONE_OR_LINK_IN_BIO.test(cleaned)) {
    return {
      valid: false,
      cleaned,
      errorBn: 'নিরাপত্তার জন্য বায়োতে ফোন নম্বর, লিংক বা সোশ্যাল আইডি দেওয়া যাবে না।',
    };
  }
  return { valid: true, cleaned };
}

export const AVATAR_UPLOAD_RULES = {
  maxBytes: 2 * 1024 * 1024, // 2 MB
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] as const,
} as const;

export function validateAvatarUpload(file: {
  size: number;
  type: string;
}): { valid: true } | { valid: false; errorBn: string } {
  if (!(AVATAR_UPLOAD_RULES.allowedMimeTypes as readonly string[]).includes(file.type)) {
    return { valid: false, errorBn: 'শুধুমাত্র JPG, PNG অথবা WebP ছবি আপলোড করা যাবে।' };
  }
  if (file.size > AVATAR_UPLOAD_RULES.maxBytes) {
    return { valid: false, errorBn: 'ছবির সাইজ সর্বোচ্চ ২ এমবি হতে হবে।' };
  }
  return { valid: true };
}

export interface GuestListenerDiscoveryFilter {
  readonly categoryId?: string | 'all';
  readonly media?: CallMedia | 'all';
  readonly availableOnly?: boolean;
  readonly language?: 'bn' | 'en' | 'all';
  readonly searchQuery?: string;
}

/**
 * Validates Listener profile category tags against Admin-enabled categories.
 */
export function validateListenerCategorySelection(
  requestedIds: readonly string[],
  options?: { maxAllowed?: number; enabledCategoryIds?: ReadonlySet<string> },
): { valid: boolean; selectedIds: string[]; errorBn?: string } {
  const maxAllowed = Math.max(1, Math.min(13, options?.maxAllowed ?? 5));
  const allowed =
    options?.enabledCategoryIds ??
    new Set(SERVICE_CATEGORIES_V3.filter((c) => c.defaultEnabled).map((c) => c.id));

  const unique: string[] = [];
  for (const id of requestedIds) {
    if (allowed.has(id) && !unique.includes(id)) {
      unique.push(id);
    }
  }

  if (unique.length === 0) {
    return { valid: false, selectedIds: [], errorBn: 'কমপক্ষে ১টি পছন্দের ক্যাটাগরি বেছে নিন।' };
  }
  if (unique.length > maxAllowed) {
    return {
      valid: false,
      selectedIds: unique.slice(0, maxAllowed),
      errorBn: `সর্বোচ্চ ${maxAllowed}টি ক্যাটাগরি নির্বাচন করা যাবে।`,
    };
  }
  return { valid: true, selectedIds: unique };
}

const TIER_RANK: Record<string, number> = {
  ambassador: 6,
  platinum: 5,
  gold: 4,
  silver: 3,
  rising: 2,
  starter: 1,
};

/**
 * Guest Discovery Filter + Smart Category Ranking.
 * Works cleanly with existing `online_listeners_by_media()` rows even before optional category tags are populated.
 */
export function filterAndRankListeners(
  listeners: readonly DiscoverableListener[],
  filter: GuestListenerDiscoveryFilter = {},
): DiscoverableListener[] {
  const query = filter.searchQuery?.trim().toLowerCase() ?? '';
  const targetCategory = filter.categoryId && filter.categoryId !== 'all' ? filter.categoryId : null;

  const matched = listeners.filter((listener) => {
    if (filter.availableOnly && listener.is_busy) return false;
    if (filter.media === 'audio' && !listener.accepts_audio) return false;
    if (filter.media === 'video' && !listener.accepts_video) return false;
    if (filter.language && filter.language !== 'all' && listener.languages?.length) {
      if (!listener.languages.includes(filter.language)) return false;
    }
    if (targetCategory) {
      const tags = listener.categoryIds ?? [];
      if (!tags.includes(targetCategory)) return false;
    }
    if (query && !listener.nickname.toLowerCase().includes(query)) {
      return false;
    }
    return true;
  });

  return [...matched].sort((a, b) => {
    // 1. Available listeners always appear above "In Session"
    if (a.is_busy !== b.is_busy) return a.is_busy ? 1 : -1;
    // 2. Primary category match ranks above secondary tag match
    if (targetCategory) {
      const aPrimary = a.primaryCategoryId === targetCategory ? 1 : 0;
      const bPrimary = b.primaryCategoryId === targetCategory ? 1 : 0;
      if (aPrimary !== bPrimary) return bPrimary - aPrimary;
    }
    // 3. Verified & achievement tier boost
    const aScore = (a.isVerified ? 2 : 0) + (TIER_RANK[a.achievementTier ?? ''] ?? 0);
    const bScore = (b.isVerified ? 2 : 0) + (TIER_RANK[b.achievementTier ?? ''] ?? 0);
    if (aScore !== bScore) return bScore - aScore;
    return a.nickname.localeCompare(b.nickname, 'bn');
  });
}

/** Section 04 — Transparent Pricing Presentation (reads live CashRate; never alters billing math) */
export interface SessionPricingPresentation {
  readonly media: CallMedia;
  readonly categoryLabelBn: string;
  readonly guestPerMinutePaisa: number;
  readonly guestPerMinuteFormatted: string;
  readonly guestTenMinEstimateFormatted: string;
  readonly guestBalanceFormatted: string | null;
  readonly estimatedAffordableMinutes: number | null;
  readonly listenerPerMinutePaisa: number;
  readonly listenerPerMinuteFormatted: string;
  readonly listenerTenMinPotentialFormatted: string;
  readonly platformGrossSharePerMinutePaisa: number;
}

export function buildSessionPricingPresentation(params: {
  rate: CashRate;
  categoryLabelBn?: string;
  guestBalancePaisa?: number | null;
}): SessionPricingPresentation {
  const guestMin = Math.max(0, Math.round(params.rate.customer_paisa));
  const listenerMin = Math.max(0, Math.round(params.rate.listener_paisa));
  const balance =
    typeof params.guestBalancePaisa === 'number' && Number.isFinite(params.guestBalancePaisa)
      ? Math.max(0, Math.round(params.guestBalancePaisa))
      : null;

  return {
    media: params.rate.media,
    categoryLabelBn: params.categoryLabelBn ?? 'Friendly Talk Session',
    guestPerMinutePaisa: guestMin,
    guestPerMinuteFormatted: taka(guestMin),
    guestTenMinEstimateFormatted: taka(guestMin * 10),
    guestBalanceFormatted: balance !== null ? taka(balance) : null,
    estimatedAffordableMinutes: balance !== null && guestMin > 0 ? Math.floor(balance / guestMin) : null,
    listenerPerMinutePaisa: listenerMin,
    listenerPerMinuteFormatted: taka(listenerMin),
    listenerTenMinPotentialFormatted: taka(listenerMin * 10),
    platformGrossSharePerMinutePaisa: Math.max(0, guestMin - listenerMin),
  };
}
