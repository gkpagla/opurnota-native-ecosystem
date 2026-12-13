import { requireOptionalNativeModule, type EventSubscription } from 'expo-modules-core';

export interface PendingCallAction { dispatchId: string; action: 'answer' | 'decline'; at: number }
export interface CallReadiness {
  notifications: boolean;
  fullScreen: boolean;
  batteryUnrestricted: boolean;
  firebase: boolean;
  manufacturer: string;
  sdk: number;
}

interface NativeModule {
  getPushToken(): Promise<string | null>;
  deletePushToken(): Promise<null>;
  setSignedIn(signedIn: boolean): void;
  takePendingAction(): PendingCallAction | null;
  startRinging(): void;
  stopRinging(): void;
  setOverLockScreen(on: boolean): void;
  isDeviceLocked(): boolean;
  getReadiness(): CallReadiness;
  openSettings(which: 'fullScreen' | 'battery' | 'notifications' | 'app'): void;
  addListener(event: 'onPushToken', listener: (e: { token: string }) => void): EventSubscription;
}

/** Null on platforms/builds without the module (iOS, web, the guest app). Every caller must handle null. */
const native = requireOptionalNativeModule<NativeModule>('OpurnotaCall');

export const callNative = native
  ? {
      available: true as const,
      getPushToken: () => native.getPushToken(),
      deletePushToken: () => native.deletePushToken(),
      setSignedIn: (v: boolean) => native.setSignedIn(v),
      takePendingAction: () => native.takePendingAction(),
      startRinging: () => native.startRinging(),
      stopRinging: () => native.stopRinging(),
      setOverLockScreen: (on: boolean) => native.setOverLockScreen(on),
      isDeviceLocked: () => { try { return native.isDeviceLocked(); } catch { return false; } },
      getReadiness: () => native.getReadiness(),
      openSettings: (which: 'fullScreen' | 'battery' | 'notifications' | 'app') => native.openSettings(which),
      onPushToken: (fn: (token: string) => void) => native.addListener('onPushToken', (e) => fn(e.token)),
    }
  : null;
