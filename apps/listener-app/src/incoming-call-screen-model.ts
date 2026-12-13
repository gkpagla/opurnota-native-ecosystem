import {
  COMMUNITY_SAFETY_POLICY_V3,
  SESSION_TERMINOLOGY_V3,
  type CallMedia,
} from '@opurnota/shared-core';
import {
  computeResponsiveLayout,
  type FullScreenPopupCommand,
  type ResponsiveLayoutTokens,
  type ViewportMetrics,
} from '@opurnota/native-core';

export interface IncomingCallScreenModel {
  readonly visible: boolean;
  readonly dispatchId: string;
  readonly callId: string;
  readonly media: CallMedia;
  readonly mediaLabelBn: string;
  readonly callerNickname: string;
  readonly remainingSeconds: number;
  readonly wakeLockScreen: boolean;
  readonly ringtoneActive: boolean;
  readonly layout: ResponsiveLayoutTokens;
  readonly acceptLabelBn: string;
  readonly declineLabelBn: string;
  readonly silenceLabelBn: string;
  readonly safetyReminderBn: string;
}

/**
 * Computes the auto-scaled lock-screen Full-Screen Incoming Session Popup UI model
 * (SIM / WhatsApp style) with Strategy V3 Session terminology & safety reminder.
 */
export function buildIncomingCallScreenModel(params: {
  command: FullScreenPopupCommand | null;
  viewport: ViewportMetrics;
  ringtoneSilenced?: boolean;
  useSessionTerminology?: boolean;
  maxFontScaleMultiplier?: number;
  nowMs?: number;
}): IncomingCallScreenModel | null {
  const { command, viewport } = params;
  if (!command || command.action !== 'show_fullscreen_popup') return null;

  const now = params.nowMs ?? Date.now();
  const remainingSeconds = Math.max(0, Math.ceil((command.expiresAtMs - now) / 1000));
  if (remainingSeconds === 0) return null;

  const layout = computeResponsiveLayout(viewport, {
    maxFontScaleMultiplier: params.maxFontScaleMultiplier,
  });
  const useV3 = params.useSessionTerminology !== false;

  return {
    visible: true,
    dispatchId: command.dispatchId,
    callId: command.callId,
    media: command.media,
    mediaLabelBn: useV3
      ? command.media === 'video'
        ? `অপূর্ণতা ${SESSION_TERMINOLOGY_V3.videoCall.bn}`
        : `অপূর্ণতা ${SESSION_TERMINOLOGY_V3.audioCall.bn}`
      : command.media === 'video'
        ? 'অপূর্ণতা ভিডিও কল'
        : 'অপূর্ণতা ভয়েস কল',
    callerNickname: command.callerNickname,
    remainingSeconds,
    wakeLockScreen: command.wakeLockScreen,
    ringtoneActive: command.ringtone && !params.ringtoneSilenced,
    layout,
    acceptLabelBn: useV3 ? SESSION_TERMINOLOGY_V3.receiveCall.bn : 'রিসিভ করুন',
    declineLabelBn: useV3 ? SESSION_TERMINOLOGY_V3.endCall.bn : 'কেটে দিন',
    silenceLabelBn: 'রিং বন্ধ করুন',
    safetyReminderBn: COMMUNITY_SAFETY_POLICY_V3.sessionShortReminderBn,
  };
}
