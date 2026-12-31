import {
  FEATURE_FLAGS,
  type FeatureFlagDefinition,
  type FlagOverrideMap,
  type RemoteFlagOverride,
  type TargetRole,
} from '@opurnota/feature-flags';

export type AdminControlGroup =
  | 'experience'
  | 'calling'
  | 'growth'
  | 'wallet_addons'
  | 'offline';

export interface AdminFeatureControlItem {
  readonly key: string;
  readonly group: AdminControlGroup;
  readonly labelBn: string;
  readonly description: string;
  readonly enabled: boolean;
  readonly rolloutPercent: number;
  readonly allowedRoles: readonly TargetRole[];
  readonly minAppVersion: string;
  readonly killSwitch: boolean;
  readonly requiresBackendApproval?: boolean;
}

const CONTROL_META: Record<
  string,
  { group: AdminControlGroup; labelBn: string; requiresBackendApproval?: boolean }
> = {
  'ux.dark_theme': { group: 'experience', labelBn: 'লাইট ও ডার্ক থিম' },
  'ux.haptics': { group: 'experience', labelBn: 'হ্যাপটিক ফিডব্যাক' },
  'ux.skeleton_loaders': { group: 'experience', labelBn: 'স্কেলেটন লোডার' },
  'calls.network_auto_reconnect': { group: 'calling', labelBn: 'সেশন অটো-রিকানেক্ট' },
  'calls.native_incoming_ui': { group: 'calling', labelBn: 'নেটিভ ইনকামিং সেশন স্ক্রিন' },
  'calls.fullscreen_incoming_popup': { group: 'calling', labelBn: 'ফুল-স্ক্রিন পপ-আপ সেশন (সিম/হোয়াটসঅ্যাপ স্টাইল)' },
  'calls.oem_battery_guard_prompt': { group: 'calling', labelBn: 'ব্যাকগ্রাউন্ড ও ব্যাটারি অপ্টিমাইজেশন গাইড' },
  'calls.proximity_earpiece_routing': { group: 'calling', labelBn: 'অটো ইয়ারপিস ও প্রক্সিমিটি সেন্সর' },
  'ux.auto_responsive_scale': { group: 'experience', labelBn: 'সব মোবাইলে অটো ফুল-স্ক্রিন সাইজ' },
  'calls.scheduled_bookings': {
    group: 'calling',
    labelBn: 'শিডিউলড সেশন বুকিং',
    requiresBackendApproval: true,
  },
  'ai.smart_matching': { group: 'growth', labelBn: 'এআই স্মার্ট ম্যাচিং' },
  'social.favorites': { group: 'growth', labelBn: 'পছন্দের শ্রোতা (Favorites)' },
  'gamification.badges_streaks': {
    group: 'growth',
    labelBn: 'ব্যাজ, স্ট্রিক, রেফারেল ও কুপন',
    requiresBackendApproval: true,
  },
  'wallet.tips_additive': {
    group: 'wallet_addons',
    labelBn: 'অ্যাডিটিভ টিপস ও গিফট',
    requiresBackendApproval: true,
  },
  'offline.cache': { group: 'offline', labelBn: 'অফলাইন ক্যাশ' },
  'terminology.session_mode_v3': { group: 'experience', labelBn: 'প্রফেশনাল সেশন টার্মিনোলজি (V3)' },
  'safety.community_policy_guard': { group: 'experience', labelBn: 'শালীনতা নীতিমালা ও সেশন রিমাইন্ডার' },
  'categories.listener_profile_tags': { group: 'growth', labelBn: 'শ্রোতা প্রোফাইল ক্যাটাগরি নির্বাচন' },
  'categories.guest_discovery_filter': { group: 'growth', labelBn: 'অতিথি ক্যাটাগরি ফিল্টার ও ম্যাচিং' },
  'achievements.listener_tiers': { group: 'growth', labelBn: 'শ্রোতা অ্যাচিভমেন্ট লেভেল ও ব্যাজ' },
  'opportunity.centre_enabled': {
    group: 'growth',
    labelBn: 'অপরচুনিটি সেন্টার (অতিরিক্ত কাজের প্যানেল)',
    requiresBackendApproval: true,
  },
  'opportunity.cash_rewards_enabled': {
    group: 'wallet_addons',
    labelBn: 'টাস্ক ক্যাশ রিওয়ার্ড (ডিফল্ট বন্ধ)',
    requiresBackendApproval: true,
  },
  'opportunity.referral_rewards_enabled': {
    group: 'wallet_addons',
    labelBn: 'রেফারেল কন্ট্রিবিউশন রিওয়ার্ড (২০% প্রফিট গার্ড)',
    requiresBackendApproval: true,
  },
  'auth.registration_otp_enabled': {
    group: 'experience',
    labelBn: 'রেজিস্ট্রেশন ওটিপি ভেরিফিকেশন (ডিফল্ট বন্ধ)',
    requiresBackendApproval: true,
  },
  'auth.international_phone_enabled': { group: 'experience', labelBn: 'আন্তর্জাতিক ফোন নম্বরে রেজিস্ট্রেশন ও লগইন' },
  'auth.native_passkey_enabled': {
    group: 'experience',
    labelBn: 'অ্যাপে পাসকি লগইন (assetlinks সেটআপের পর চালু করুন)',
    requiresBackendApproval: true,
  },
  'auth.biometric_quick_login': { group: 'experience', labelBn: 'আঙুলের ছাপ / ফেস দিয়ে দ্রুত লগইন' },
  'profile.listener_photo_bio': {
    group: 'experience',
    labelBn: 'শ্রোতা প্রোফাইল ছবি ও নিজের সম্পর্কে (Bio)',
  },
};

/**
 * Admin-tunable operational values for native apps & marketing controls (non-financial session billing).
 * Live session rates, free allowance, rounding, and settlement remain strictly locked in Supabase.
 */
export interface AdminNativeRuntimeValues {
  readonly ringTimeoutSeconds: number;
  readonly reconnectGraceSeconds: number;
  readonly presenceHeartbeatSeconds: number;
  readonly maxFontScaleMultiplier: number;
  readonly minSupportedGuestVersion: string;
  readonly minSupportedListenerVersion: string;
  readonly maxCategoriesPerListener: number;
  readonly marketingRewardCapPercent: number;
  readonly monthlyMarketingBudgetPaisa: number;
  readonly otpExpirySeconds: number;
  readonly otpResendCooldownSeconds: number;
  readonly maxListenerBioLength: number;
}

export const DEFAULT_ADMIN_NATIVE_VALUES: AdminNativeRuntimeValues = {
  ringTimeoutSeconds: 45,
  reconnectGraceSeconds: 18,
  presenceHeartbeatSeconds: 25,
  maxFontScaleMultiplier: 1.2,
  minSupportedGuestVersion: '1.0.0',
  minSupportedListenerVersion: '1.0.0',
  maxCategoriesPerListener: 5,
  marketingRewardCapPercent: 20,
  monthlyMarketingBudgetPaisa: 0, // Safely ৳0 until Admin sets prepaid budget
  otpExpirySeconds: 180,
  otpResendCooldownSeconds: 60,
  maxListenerBioLength: 240,
};

export function sanitizeAdminNativeValues(
  input: Partial<AdminNativeRuntimeValues>,
): AdminNativeRuntimeValues {
  const clamp = (val: number | undefined, fallback: number, min: number, max: number) =>
    typeof val === 'number' && Number.isFinite(val) ? Math.max(min, Math.min(max, val)) : fallback;

  return {
    ringTimeoutSeconds: Math.round(clamp(input.ringTimeoutSeconds, DEFAULT_ADMIN_NATIVE_VALUES.ringTimeoutSeconds, 20, 90)),
    reconnectGraceSeconds: Math.round(clamp(input.reconnectGraceSeconds, DEFAULT_ADMIN_NATIVE_VALUES.reconnectGraceSeconds, 5, 45)),
    presenceHeartbeatSeconds: Math.round(clamp(input.presenceHeartbeatSeconds, DEFAULT_ADMIN_NATIVE_VALUES.presenceHeartbeatSeconds, 15, 50)),
    maxFontScaleMultiplier: Number(clamp(input.maxFontScaleMultiplier, DEFAULT_ADMIN_NATIVE_VALUES.maxFontScaleMultiplier, 1.0, 1.4).toFixed(2)),
    minSupportedGuestVersion: input.minSupportedGuestVersion?.trim() || DEFAULT_ADMIN_NATIVE_VALUES.minSupportedGuestVersion,
    minSupportedListenerVersion: input.minSupportedListenerVersion?.trim() || DEFAULT_ADMIN_NATIVE_VALUES.minSupportedListenerVersion,
    maxCategoriesPerListener: Math.round(clamp(input.maxCategoriesPerListener, DEFAULT_ADMIN_NATIVE_VALUES.maxCategoriesPerListener, 1, 13)),
    marketingRewardCapPercent: Math.round(clamp(input.marketingRewardCapPercent, DEFAULT_ADMIN_NATIVE_VALUES.marketingRewardCapPercent, 0, 35)),
    monthlyMarketingBudgetPaisa: Math.round(clamp(input.monthlyMarketingBudgetPaisa, DEFAULT_ADMIN_NATIVE_VALUES.monthlyMarketingBudgetPaisa, 0, 500_000_000)),
    otpExpirySeconds: Math.round(clamp(input.otpExpirySeconds, DEFAULT_ADMIN_NATIVE_VALUES.otpExpirySeconds, 60, 600)),
    otpResendCooldownSeconds: Math.round(clamp(input.otpResendCooldownSeconds, DEFAULT_ADMIN_NATIVE_VALUES.otpResendCooldownSeconds, 30, 180)),
    maxListenerBioLength: Math.round(clamp(input.maxListenerBioLength, DEFAULT_ADMIN_NATIVE_VALUES.maxListenerBioLength, 80, 400)),
  };
}

const ALL_ROLES: readonly TargetRole[] = ['a', 'b', 'admin'];

/**
 * Builds the complete Admin Panel control list by merging static feature-flag definitions
 * with saved remote overrides so Admin can manage every option (ON/OFF, role, rollout %, kill switch)
 * from one unified dashboard screen.
 */
export function buildAdminFeatureCatalog(
  overrides: FlagOverrideMap = {},
  extraDefinitions: readonly FeatureFlagDefinition[] = [],
): AdminFeatureControlItem[] {
  const allDefs: FeatureFlagDefinition[] = [
    ...Object.values(FEATURE_FLAGS),
    ...extraDefinitions,
  ];

  return allDefs.map((def) => {
    const remote = overrides[def.key];
    const meta = CONTROL_META[def.key] ?? {
      group: 'experience' as const,
      labelBn: def.key,
    };

    return {
      key: def.key,
      group: meta.group,
      labelBn: meta.labelBn,
      description: def.description,
      enabled: remote ? remote.enabled : def.defaultEnabled,
      rolloutPercent: clampRollout(remote?.rolloutPercent ?? def.rolloutPercent ?? 100),
      allowedRoles: remote?.allowedRoles ?? def.allowedRoles ?? ALL_ROLES,
      minAppVersion: remote?.minAppVersion ?? def.minAppVersion ?? '0.1.0',
      killSwitch: Boolean(remote?.killSwitch ?? def.killSwitch ?? false),
      requiresBackendApproval: meta.requiresBackendApproval,
    };
  });
}

export function clampRollout(value: number): number {
  if (!Number.isFinite(value)) return 100;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Converts Admin Panel form state into a clean FlagOverrideMap ready for remote storage
 * (once the admin remote-config storage table/RPC is approved) or local sandbox preview.
 */
export function toRemoteFlagOverrides(
  items: readonly AdminFeatureControlItem[],
): FlagOverrideMap {
  const map: FlagOverrideMap = {};
  for (const item of items) {
    const entry: RemoteFlagOverride = {
      enabled: Boolean(item.enabled),
      rolloutPercent: clampRollout(item.rolloutPercent),
      allowedRoles: [...item.allowedRoles],
      minAppVersion: item.minAppVersion.trim() || '0.1.0',
      killSwitch: Boolean(item.killSwitch),
    };
    map[item.key] = entry;
  }
  return map;
}
