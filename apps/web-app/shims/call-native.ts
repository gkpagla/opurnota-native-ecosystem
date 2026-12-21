// The Android ringing service does not exist in a browser. Every caller already handles null.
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
export const presenceStorage = null;
export const callNative: null = null;
