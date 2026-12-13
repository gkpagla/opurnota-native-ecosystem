import type { CallMedia, IncomingCallOffer } from '@opurnota/shared-core';

export type IncomingPushEventType = 'incoming_call' | 'call_cancelled' | 'call_answered_elsewhere';

/**
 * High-priority DATA-ONLY FCM payload contract.
 * CRITICAL: Backend FCM dispatch MUST send data-only messages (no top-level `notification` block)
 * with `android.priority = "high"` and `android.ttl = "45s"` so Android wakes the killed app
 * and triggers the lock-screen full-screen incoming call popup.
 */
export interface IncomingCallPushPayload {
  readonly type: IncomingPushEventType;
  readonly dispatchId: string;
  readonly callId: string;
  readonly media: CallMedia;
  readonly callerNickname: string;
  readonly sentAtMs: number;
  readonly ttlSeconds: number;
}

export interface FullScreenPopupCommand {
  readonly action: 'show_fullscreen_popup' | 'dismiss_popup';
  readonly dispatchId: string;
  readonly callId: string;
  readonly media: CallMedia;
  readonly callerNickname: string;
  readonly expiresAtMs: number;
  readonly ringtone: boolean;
  readonly vibrate: boolean;
  readonly wakeLockScreen: boolean;
}

const UUID_REGEX = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export function parseIncomingPushData(
  data: Record<string, string | undefined>,
  nowMs = Date.now(),
): IncomingCallPushPayload | null {
  const type = data.type;
  if (type !== 'incoming_call' && type !== 'call_cancelled' && type !== 'call_answered_elsewhere') {
    return null;
  }

  const dispatchId = data.dispatch_id?.trim() ?? '';
  const callId = data.call_id?.trim() ?? '';
  if (!UUID_REGEX.test(dispatchId) || !UUID_REGEX.test(callId)) {
    return null;
  }

  const media: CallMedia = data.media === 'video' ? 'video' : 'audio';
  const callerNickname = (data.caller_nickname ?? 'অপূর্নতা অতিথি').trim().slice(0, 40) || 'অপূর্নতা অতিথি';
  const sentAtMs = Number(data.sent_at_ms);
  const ttlSeconds = Math.max(15, Math.min(90, Number(data.ttl_seconds) || 45));

  return {
    type,
    dispatchId,
    callId,
    media,
    callerNickname,
    sentAtMs: Number.isFinite(sentAtMs) && sentAtMs > 0 ? sentAtMs : nowMs,
    ttlSeconds,
  };
}

/**
 * Deduplicates incoming calls across FCM data push, Supabase Realtime, and `cash_incoming` polling
 * so the device NEVER double-rings or shows stale popups after caller hangup.
 */
export class IncomingCallCoordinator {
  private readonly seenDispatches = new Map<string, number>();
  private activeDispatchId: string | null = null;

  handlePushPayload(
    payload: IncomingCallPushPayload,
    options?: { fullScreenEnabled?: boolean; nowMs?: number },
  ): FullScreenPopupCommand | null {
    const now = options?.nowMs ?? Date.now();
    this.pruneExpired(now);

    if (payload.type === 'call_cancelled' || payload.type === 'call_answered_elsewhere') {
      if (this.activeDispatchId === payload.dispatchId) {
        this.activeDispatchId = null;
      }
      this.seenDispatches.set(payload.dispatchId, now + 120_000);
      return {
        action: 'dismiss_popup',
        dispatchId: payload.dispatchId,
        callId: payload.callId,
        media: payload.media,
        callerNickname: payload.callerNickname,
        expiresAtMs: now,
        ringtone: false,
        vibrate: false,
        wakeLockScreen: false,
      };
    }

    const expiresAtMs = payload.sentAtMs + payload.ttlSeconds * 1000;
    if (now >= expiresAtMs) return null; // Stale push received after timeout
    if (this.seenDispatches.has(payload.dispatchId)) return null; // Already ringing/handled

    this.seenDispatches.set(payload.dispatchId, expiresAtMs + 60_000);
    this.activeDispatchId = payload.dispatchId;

    return {
      action: 'show_fullscreen_popup',
      dispatchId: payload.dispatchId,
      callId: payload.callId,
      media: payload.media,
      callerNickname: payload.callerNickname,
      expiresAtMs,
      ringtone: true,
      vibrate: true,
      wakeLockScreen: options?.fullScreenEnabled !== false,
    };
  }

  handleRpcOffer(
    offer: IncomingCallOffer,
    options?: { ringTimeoutSeconds?: number; fullScreenEnabled?: boolean; nowMs?: number },
  ): FullScreenPopupCommand | null {
    const now = options?.nowMs ?? Date.now();
    // Live cash_offers rows carry no call id (it exists only after acceptance) and no caller nickname.
    // The ring window follows the server's expires_at; ringTimeoutSeconds is only a fallback.
    const serverTtl = Math.ceil((Date.parse(offer.expires_at) - now) / 1000);
    return this.handlePushPayload(
      {
        type: 'incoming_call',
        dispatchId: offer.dispatch_id,
        callId: '',
        media: offer.media,
        callerNickname: 'অপূর্নতা অতিথি',
        sentAtMs: now,
        ttlSeconds: Number.isFinite(serverTtl) ? Math.max(0, serverTtl) : options?.ringTimeoutSeconds ?? 45,
      },
      { fullScreenEnabled: options?.fullScreenEnabled, nowMs: now },
    );
  }

  markDispatchClosed(dispatchId: string, nowMs = Date.now()): void {
    if (this.activeDispatchId === dispatchId) {
      this.activeDispatchId = null;
    }
    this.seenDispatches.set(dispatchId, nowMs + 120_000);
  }

  getActiveDispatchId(): string | null {
    return this.activeDispatchId;
  }

  private pruneExpired(nowMs: number): void {
    for (const [id, expiry] of this.seenDispatches.entries()) {
      if (expiry <= nowMs) this.seenDispatches.delete(id);
    }
  }
}
