import type { UserRole } from '@opurnota/shared-core';

export const ANDROID_NOTIFICATION_CHANNELS = {
  incomingCalls: {
    id: 'opurnota_incoming_calls_v1',
    nameBn: 'ইনকামিং সেশন (ফুল-স্ক্রিন)',
    descriptionBn: 'সিম ও হোয়াটসঅ্যাপের মতো ফুল-স্ক্রিন রিংটোন পপ-আপ',
    importance: 'MAX',
    soundUsage: 'NOTIFICATION_RINGTONE',
    vibrationPatternMs: [0, 900, 600, 900, 600],
    bypassDnd: true,
    lockscreenVisibility: 'PUBLIC',
    fullScreenIntent: true,
  },
  activeCall: {
    id: 'opurnota_active_call_v1',
    nameBn: 'চলমান সেশন',
    descriptionBn: 'সেশন চলাকালীন মাইক্রোফোন ও অডিও সংযোগ সচল রাখে',
    importance: 'LOW',
    ongoing: true,
    lockscreenVisibility: 'PUBLIC',
  },
  supportAndWallet: {
    id: 'opurnota_updates_v1',
    nameBn: 'ওয়ালেট ও সাপোর্ট বার্তা',
    descriptionBn: 'টাকা জমা, উত্তোলন ও অ্যাডমিন বার্তা',
    importance: 'HIGH',
  },
} as const;

export const ANDROID_MANIFEST_PERMISSIONS = {
  common: [
    'android.permission.INTERNET',
    'android.permission.ACCESS_NETWORK_STATE',
    'android.permission.RECORD_AUDIO',
    'android.permission.MODIFY_AUDIO_SETTINGS',
    'android.permission.CAMERA',
    'android.permission.BLUETOOTH_CONNECT',
    'android.permission.WAKE_LOCK',
    'android.permission.VIBRATE',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_MICROPHONE',
    'android.permission.FOREGROUND_SERVICE_CAMERA',
    'android.permission.FOREGROUND_SERVICE_PHONE_CALL',
  ],
  listenerIncomingCall: [
    'android.permission.USE_FULL_SCREEN_INTENT',
    'android.permission.MANAGE_OWN_CALLS',
    'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
    'android.permission.RECEIVE_BOOT_COMPLETED',
  ],
} as const;

export const INCOMING_CALL_ACTIVITY_FLAGS = {
  showWhenLocked: true,
  turnScreenOn: true,
  dismissKeyguard: true,
  keepScreenOnWhileRinging: true,
  launchMode: 'singleTop',
  excludeFromRecents: true,
} as const;

export type ReliabilityCheckKey =
  | 'notifications'
  | 'full_screen_intent'
  | 'battery_optimization_ignored'
  | 'microphone'
  | 'camera'
  | 'bluetooth_audio';

export interface DevicePermissionStatus {
  readonly androidApiLevel: number;
  readonly manufacturer?: string;
  readonly notificationsGranted: boolean;
  readonly fullScreenIntentGranted: boolean;
  readonly batteryOptimizationIgnored: boolean;
  readonly microphoneGranted: boolean;
  readonly cameraGranted: boolean;
  readonly bluetoothGranted: boolean;
}

export interface ReliabilityChecklistItem {
  readonly key: ReliabilityCheckKey;
  readonly required: boolean;
  readonly ok: boolean;
  readonly titleBn: string;
  readonly actionHintBn: string;
  readonly androidSettingsAction: string;
}

/**
 * Computes the exact permission & OEM reliability readiness checklist for Guest (a) and Listener (b).
 * Critical for Android 13–15+ and Xiaomi/Oppo/Vivo/Realme/Samsung background call delivery.
 */
export function buildCallReliabilityChecklist(
  role: Extract<UserRole, 'a' | 'b'>,
  status: DevicePermissionStatus,
): ReliabilityChecklistItem[] {
  const isListener = role === 'b';
  const items: ReliabilityChecklistItem[] = [
    {
      key: 'microphone',
      required: true,
      ok: status.microphoneGranted,
      titleBn: 'মাইক্রোফোন অনুমতি',
      actionHintBn: 'ভয়েস সেশনের জন্য মাইক্রোফোন চালু করুন।',
      androidSettingsAction: 'android.settings.APPLICATION_DETAILS_SETTINGS',
    },
    {
      key: 'notifications',
      required: isListener || status.androidApiLevel >= 33,
      ok: status.androidApiLevel < 33 || status.notificationsGranted,
      titleBn: 'নোটিফিকেশন অনুমতি',
      actionHintBn: 'যেকোনো সময় সেশনের অনুরোধ রিং হতে নোটিফিকেশন অনুমতি দিন।',
      androidSettingsAction: 'android.settings.APP_NOTIFICATION_SETTINGS',
    },
  ];

  if (isListener) {
    items.push(
      {
        key: 'full_screen_intent',
        required: true,
        ok: status.androidApiLevel < 34 || status.fullScreenIntentGranted,
        titleBn: 'ফুল-স্ক্রিন সেশন পপ-আপ (লক স্ক্রিন)',
        actionHintBn: 'ফোন লক থাকলেও সিম/হোয়াটসঅ্যাপের মতো ফুল-স্ক্রিন সেশনের অনুরোধ দেখাতে এটি চালু করুন।',
        androidSettingsAction: 'android.settings.MANAGE_APP_USE_FULL_SCREEN_INTENT',
      },
      {
        key: 'battery_optimization_ignored',
        required: true,
        ok: status.batteryOptimizationIgnored,
        titleBn: 'ব্যাকগ্রাউন্ড ব্যাটারি সীমাবদ্ধতা বন্ধ',
        actionHintBn: buildOemBatteryHint(status.manufacturer),
        androidSettingsAction: 'android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
      },
    );
  }

  items.push(
    {
      key: 'camera',
      required: false,
      ok: status.cameraGranted,
      titleBn: 'ক্যামেরা অনুমতি (ভিডিও সেশন)',
      actionHintBn: 'ভিডিও সেশন চালু করতে ক্যামেরা অনুমতি দিন।',
      androidSettingsAction: 'android.settings.APPLICATION_DETAILS_SETTINGS',
    },
    {
      key: 'bluetooth_audio',
      required: false,
      ok: status.androidApiLevel < 31 || status.bluetoothGranted,
      titleBn: 'ব্লুটুথ হেডসেট অডিও',
      actionHintBn: 'ব্লুটুথ ইয়ারবাডে সেশন শুনতে অনুমতি দিন।',
      androidSettingsAction: 'android.settings.APPLICATION_DETAILS_SETTINGS',
    },
  );

  return items;
}

function buildOemBatteryHint(manufacturer?: string): string {
  const brand = (manufacturer ?? '').trim().toLowerCase();
  if (brand.includes('xiaomi') || brand.includes('redmi') || brand.includes('poco')) {
    return 'Xiaomi/Redmi-তে Battery Saver = No restrictions এবং Autostart চালু করুন যাতে অ্যাপ বন্ধ থাকলেও সেশন আসে।';
  }
  if (brand.includes('oppo') || brand.includes('realme') || brand.includes('oneplus')) {
    return 'Oppo/Realme/OnePlus-এ Allow background activity ও Auto-launch চালু করুন।';
  }
  if (brand.includes('vivo') || brand.includes('iqoo')) {
    return 'Vivo/iQOO-তে High background power consumption ও Autostart চালু করুন।';
  }
  if (brand.includes('samsung')) {
    return 'Samsung-এ Battery = Unrestricted দিন যাতে Deep Sleep সেশন আটকে না দেয়।';
  }
  return 'ব্যাটারি অপ্টিমাইজেশন বন্ধ (Unrestricted) রাখুন যাতে অ্যাপ বন্ধ থাকলেও যেকোনো সময় সেশন আসে।';
}
