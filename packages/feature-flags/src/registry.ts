export type TargetRole = 'a' | 'b' | 'admin';

export interface FeatureFlagDefinition {
  readonly key: string;
  readonly defaultEnabled: boolean;
  readonly description: string;
  readonly allowedRoles?: readonly TargetRole[];
  readonly rolloutPercent?: number;
  readonly minAppVersion?: string;
  readonly killSwitch?: boolean;
}

/**
 * Central typed feature-flag catalog.
 * Additive future features default to OFF until enabled via remote config or local override,
 * ensuring zero impact on existing live calling and wallet flows.
 */
export const FEATURE_FLAGS = {
  'ux.dark_theme': {
    key: 'ux.dark_theme',
    defaultEnabled: true,
    description: 'Light and Dark theme switcher',
  },
  'ux.haptics': {
    key: 'ux.haptics',
    defaultEnabled: true,
    description: 'Native haptic feedback on primary actions and incoming sessions',
  },
  'ux.skeleton_loaders': {
    key: 'ux.skeleton_loaders',
    defaultEnabled: true,
    description: 'Smooth skeleton placeholders during network loads',
  },
  'calls.network_auto_reconnect': {
    key: 'calls.network_auto_reconnect',
    defaultEnabled: true,
    description: 'Automatic media/signaling recovery on transient mobile drops',
  },
  'calls.native_incoming_ui': {
    key: 'calls.native_incoming_ui',
    defaultEnabled: true,
    description: 'Android ConnectionService / full-screen incoming session experience',
    allowedRoles: ['b'],
  },
  'calls.fullscreen_incoming_popup': {
    key: 'calls.fullscreen_incoming_popup',
    defaultEnabled: true,
    description: 'SIM/WhatsApp-style wake & lock-screen full-screen incoming session popup',
    allowedRoles: ['b'],
  },
  'calls.oem_battery_guard_prompt': {
    key: 'calls.oem_battery_guard_prompt',
    defaultEnabled: true,
    description: 'Guided Doze/battery optimization & Android 14+ full-screen intent setup',
    allowedRoles: ['b'],
  },
  'calls.proximity_earpiece_routing': {
    key: 'calls.proximity_earpiece_routing',
    defaultEnabled: true,
    description: 'Auto earpiece + proximity sensor for voice sessions and speaker for video sessions',
    allowedRoles: ['a', 'b'],
  },
  'ux.auto_responsive_scale': {
    key: 'ux.auto_responsive_scale',
    defaultEnabled: true,
    description: 'Auto-adjust edge-to-edge full-screen layout across all mobile screen sizes',
  },
  'calls.scheduled_bookings': {
    key: 'calls.scheduled_bookings',
    defaultEnabled: false,
    description: 'Advance session slot booking with listeners',
    allowedRoles: ['a', 'b'],
  },
  'chat.paid_messages': {
    key: 'chat.paid_messages',
    defaultEnabled: false,
    description: 'Paid live chat between Guest and Listener (taka per message, Listener daily free count)',
    allowedRoles: ['a', 'b'],
  },
  'ai.smart_matching': {
    key: 'ai.smart_matching',
    defaultEnabled: false,
    description: 'Smart listener ranking and matching suggestions',
    allowedRoles: ['a'],
  },
  'social.favorites': {
    key: 'social.favorites',
    defaultEnabled: false,
    description: 'Favorite listeners quick-access list',
    allowedRoles: ['a'],
  },
  'gamification.badges_streaks': {
    key: 'gamification.badges_streaks',
    defaultEnabled: false,
    description: 'Badges, streaks, referrals, and promotional coupons',
    allowedRoles: ['a', 'b'],
  },
  'wallet.tips_additive': {
    key: 'wallet.tips_additive',
    defaultEnabled: false,
    description: 'Additive tips/gifts (requires separate approved backend contract)',
    allowedRoles: ['a', 'b'],
  },
  'offline.cache': {
    key: 'offline.cache',
    defaultEnabled: true,
    description: 'Offline read-through cache for profile, announcements, and history',
  },
  'terminology.session_mode_v3': {
    key: 'terminology.session_mode_v3',
    defaultEnabled: true,
    description: 'Use professional Session terminology across Guest and Listener UI',
  },
  'safety.community_policy_guard': {
    key: 'safety.community_policy_guard',
    defaultEnabled: true,
    description: 'Display community decency policy and in-session safety reminder',
  },
  'categories.listener_profile_tags': {
    key: 'categories.listener_profile_tags',
    defaultEnabled: false,
    description: 'Allow Listeners to add comfortable Service Categories to their profile',
    allowedRoles: ['b'],
  },
  'categories.guest_discovery_filter': {
    key: 'categories.guest_discovery_filter',
    defaultEnabled: false,
    description: 'Allow Guests to filter and match Listeners by Service Category',
    allowedRoles: ['a'],
  },
  'achievements.listener_tiers': {
    key: 'achievements.listener_tiers',
    defaultEnabled: false,
    description: 'Listener achievement badges (Starter to Ambassador) independent of core earnings',
    allowedRoles: ['a', 'b'],
  },
  'opportunity.centre_enabled': {
    key: 'opportunity.centre_enabled',
    defaultEnabled: false,
    description: 'Opportunity Centre dashboard for Listener growth, creative, and personal tasks',
    allowedRoles: ['b', 'admin'],
  },
  'opportunity.cash_rewards_enabled': {
    key: 'opportunity.cash_rewards_enabled',
    defaultEnabled: false,
    description: 'Paid task cash reward credits (OFF by default until budget and approval)',
    allowedRoles: ['b', 'admin'],
  },
  'opportunity.referral_rewards_enabled': {
    key: 'opportunity.referral_rewards_enabled',
    defaultEnabled: false,
    description: 'Verified referral contribution rewards capped by Profit Protection formula (OFF by default)',
    allowedRoles: ['b', 'admin'],
  },
  'auth.registration_otp_enabled': {
    key: 'auth.registration_otp_enabled',
    defaultEnabled: false,
    description: 'Require SMS/OTP verification during Guest & Listener registration (OFF by default; Admin-controlled)',
    allowedRoles: ['a', 'b', 'admin'],
  },
  'auth.international_phone_enabled': {
    key: 'auth.international_phone_enabled',
    defaultEnabled: true,
    description: 'Register and log in with an international (non-Bangladesh) phone number (Admin can switch OFF)',
    allowedRoles: ['a', 'b', 'admin'],
  },
  'auth.native_passkey_enabled': {
    key: 'auth.native_passkey_enabled',
    defaultEnabled: false,
    description: 'Passkey login in the Android apps (OFF until assetlinks.json and Supabase passkey origins are set up)',
    allowedRoles: ['a', 'b', 'admin'],
  },
  'auth.biometric_quick_login': {
    key: 'auth.biometric_quick_login',
    defaultEnabled: true,
    description: 'Fingerprint/face quick login (credential kept only in the Android Keystore)',
    allowedRoles: ['a', 'b', 'admin'],
  },
  'profile.listener_photo_bio': {
    key: 'profile.listener_photo_bio',
    defaultEnabled: true,
    description: 'Allow Listeners to upload a profile photo and write a short bio visible when Guests tap their portrait',
    allowedRoles: ['a', 'b'],
  },
} as const satisfies Record<string, FeatureFlagDefinition>;

export type FeatureFlagKey = keyof typeof FEATURE_FLAGS;
export type AnyFeatureFlagKey = FeatureFlagKey | (string & {});
