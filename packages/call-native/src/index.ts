import { requireOptionalNativeModule, type EventSubscription } from 'expo-modules-core';

export interface PendingCallAction { dispatchId: string; action: 'answer' | 'decline'; at: number }
export interface CallReadiness {
  notifications: boolean;
  chatAlerts?: boolean;
  fullScreen: boolean;
  batteryUnrestricted: boolean;
  firebase: boolean;
  manufacturer: string;
  sdk: number;
}

interface NativeModule {
  downloadAndInstallApk?(url: string, sha256: string, size: number, version: number): Promise<'permission_required' | 'installer_opened'>;
  setCaptureBlocked?(owner: string, blocked: boolean): Promise<void>;
  setProximity?(enabled: boolean): void;
  prepareScreenShare?(): Promise<boolean>;
  stopScreenShare?(): void;
  isScreenShareRunning?(): boolean;
  setCallMediaActive?(active: boolean, video: boolean, callId?: string | null): boolean;
  canDrawOverlays?(): boolean;
  takeNotificationTarget?(): { type: string; conversation_id?: string; dispatch_id?: string } | null;
  authGetItem?(key: string): Promise<string | null>;
  authSetItem?(key: string, value: string): Promise<void>;
  authRemoveItem?(key: string): Promise<void>;
  configurePresence?(url: string, apiKey: string): Promise<void>;
  getPushToken(): Promise<string | null>;
  deletePushToken(): Promise<null>;
  setSignedIn(signedIn: boolean): void;
  takePendingAction(): PendingCallAction | null;
  startRinging(): void;
  stopRinging(): void;
  setOverLockScreen(on: boolean): void;
  isDeviceLocked(): boolean;
  getReadiness(): CallReadiness;
  openSettings(which: 'fullScreen' | 'battery' | 'notifications' | 'app' | 'install' | 'overlay'): void;
  addListener(event: string, listener: (e: any) => void): EventSubscription;
}

/** Null on platforms/builds without the module (iOS, web, the guest app). Every caller must handle null. */
const native = requireOptionalNativeModule<NativeModule>('OpurnotaCall');

export const presenceStorage = native?.authGetItem && native.authSetItem && native.authRemoveItem ? {
  getItem: (key: string) => native.authGetItem!(key),
  setItem: (key: string, value: string) => native.authSetItem!(key, value),
  removeItem: (key: string) => native.authRemoveItem!(key),
} : null;

export const callNative = native
  ? {
      available: true as const,
      canInstallApk: Boolean(native.downloadAndInstallApk),
      downloadAndInstallApk: (url: string, sha256: string, size: number, version: number) => native.downloadAndInstallApk!(url, sha256, size, version),
      setCaptureBlocked: (owner: string, blocked: boolean) => native.setCaptureBlocked?.(owner, blocked) ?? Promise.resolve(),
      setProximity: (enabled: boolean) => native.setProximity?.(enabled),
      canShareScreen: Boolean(native.prepareScreenShare),
      prepareScreenShare: () => native.prepareScreenShare?.() ?? Promise.resolve(false),
      stopScreenShare: () => native.stopScreenShare?.(),
      isScreenShareRunning: () => native.isScreenShareRunning?.() ?? false,
      setCallMediaActive: (active: boolean, video: boolean, callId?: string | null) => native.setCallMediaActive?.(active, video, callId ?? null) ?? false,
      canDrawOverlays: () => native.canDrawOverlays?.() ?? false,
      takeNotificationTarget: () => native.takeNotificationTarget?.() ?? null,
      onNotificationOpen: (fn: () => void) => native.addListener('onNotificationOpen', fn),
      configurePresence: (url: string, apiKey: string) => native.configurePresence?.(url, apiKey),
      getPushToken: () => native.getPushToken(),
      deletePushToken: () => native.deletePushToken(),
      setSignedIn: (v: boolean) => native.setSignedIn(v),
      takePendingAction: () => native.takePendingAction(),
      startRinging: () => native.startRinging(),
      stopRinging: () => native.stopRinging(),
      setOverLockScreen: (on: boolean) => native.setOverLockScreen(on),
      isDeviceLocked: () => { try { return native.isDeviceLocked(); } catch { return false; } },
      getReadiness: () => native.getReadiness(),
      openSettings: (which: 'fullScreen' | 'battery' | 'notifications' | 'app' | 'install' | 'overlay') => native.openSettings(which),
      onPushToken: (fn: (token: string) => void) => native.addListener('onPushToken', (e) => fn(e.token)),
    }
  : null;
