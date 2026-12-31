import type { OpurnotaEventBus } from '@opurnota/feature-flags';
import type {
  AgoraTokenResponse,
  CallMedia,
  IncomingCallOffer,
  TurnCredentialsResponse,
} from '@opurnota/shared-core';
import {
  createBackendApiClient,
  createLiveRpcAdapter,
  sessionUserMessage,
} from '@opurnota/shared-core';

export type CallPhase =
  | 'idle'
  | 'ringing_outgoing'
  | 'ringing_incoming'
  | 'reserving'
  | 'connecting_media'
  | 'active'
  | 'reconnecting'
  | 'ending';

export type AudioOutputRoute = 'earpiece' | 'speaker' | 'bluetooth';

export interface NativeMediaBridge {
  startForegroundCallService(params: { callId: string; media: CallMedia }): Promise<void>;
  stopForegroundCallService(): Promise<void>;
  setAudioRoute(route: AudioOutputRoute): Promise<void>;
  setProximitySensorEnabled(enabled: boolean): Promise<void>;
  setKeepScreenOn(enabled: boolean): Promise<void>;
  joinAgora(params: { appId: string; token: string; channel: string; uid: number; media: CallMedia }): Promise<void>;
  joinWebRtc(params: { callId: string; media: CallMedia; iceServers: TurnCredentialsResponse['iceServers'] }): Promise<void>;
  leaveMedia(): Promise<void>;
  stopRingtoneAndDismissPopup(dispatchId?: string): Promise<void>;
}

export interface CallSnapshot {
  readonly phase: CallPhase;
  readonly callId: string | null;
  readonly dispatchId: string | null;
  readonly media: CallMedia | null;
  readonly audioRoute: AudioOutputRoute;
  readonly proximityEnabled: boolean;
  readonly muted: boolean;
  readonly reconnectDeadlineMs: number | null;
  readonly errorMessage: string | null;
}

export interface NativeCallControllerDeps {
  readonly rpc: ReturnType<typeof createLiveRpcAdapter>;
  readonly backendApi: ReturnType<typeof createBackendApiClient>;
  readonly mediaBridge: NativeMediaBridge;
  readonly events: OpurnotaEventBus;
  readonly createReservationToken: () => string;
  readonly reconnectGraceSeconds?: number;
  readonly proximityRoutingEnabled?: boolean;
}

/**
 * Production native call lifecycle controller.
 * - Uses locked live Supabase RPCs 1:1 (zero financial math changes).
 * - Fetches Agora/TURN tokens strictly via backend Bearer API routes (zero secrets in app).
 * - Applies SIM/WhatsApp audio & proximity policy: earpiece+proximity for voice, speaker+keepScreenOn for video.
 * - Handles mobile network drops with auto-reconnect grace window and double-retry `cash_end_call` cleanup.
 */
export class NativeCallController {
  private state: CallSnapshot = {
    phase: 'idle',
    callId: null,
    dispatchId: null,
    media: null,
    audioRoute: 'earpiece',
    proximityEnabled: false,
    muted: false,
    reconnectDeadlineMs: null,
    errorMessage: null,
  };

  private readonly subscribers = new Set<(snapshot: CallSnapshot) => void>();
  private readonly deps: NativeCallControllerDeps;
  private connectedAtMs: number | null = null;

  constructor(deps: NativeCallControllerDeps) {
    this.deps = deps;
  }

  getSnapshot(): CallSnapshot {
    return this.state;
  }

  subscribe(listener: (snapshot: CallSnapshot) => void): () => void {
    this.subscribers.add(listener);
    listener(this.state);
    return () => {
      this.subscribers.delete(listener);
    };
  }

  private setState(patch: Partial<CallSnapshot>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.subscribers) {
      listener(this.state);
    }
  }

  /** Default SIM/WhatsApp audio route: voice -> earpiece + proximity, video -> speaker + keepScreenOn. */
  private async applyDefaultAudioPolicy(media: CallMedia): Promise<void> {
    const useProximity = this.deps.proximityRoutingEnabled !== false && media === 'audio';
    const route: AudioOutputRoute = media === 'video' ? 'speaker' : 'earpiece';
    await this.deps.mediaBridge.setAudioRoute(route);
    await this.deps.mediaBridge.setProximitySensorEnabled(useProximity);
    await this.deps.mediaBridge.setKeepScreenOn(media === 'video');
    this.setState({ audioRoute: route, proximityEnabled: useProximity });
  }

  async toggleAudioRoute(route: AudioOutputRoute): Promise<void> {
    const useProximity = this.deps.proximityRoutingEnabled !== false && this.state.media === 'audio' && route === 'earpiece';
    await this.deps.mediaBridge.setAudioRoute(route);
    await this.deps.mediaBridge.setProximitySensorEnabled(useProximity);
    this.setState({ audioRoute: route, proximityEnabled: useProximity });
  }

  async startOutgoingCall(params: { media: CallMedia; expectedPaisa: number }): Promise<string> {
    if (this.state.phase !== 'idle') {
      throw new Error('Another session is already in progress.');
    }
    this.setState({ phase: 'ringing_outgoing', media: params.media, errorMessage: null });

    const { data: callId, error } = await this.deps.rpc.startCall(params);
    if (error || !callId) {
      this.setState({ phase: 'idle', media: null, errorMessage: error?.message ?? 'সেশন শুরু করা যায়নি।' });
      throw new Error(sessionUserMessage(error?.message, 'Failed to start session.'));
    }

    this.setState({ callId });
    this.deps.events.emit('call:started', { callId, media: params.media });
    return callId;
  }

  async acceptIncomingCall(offer: IncomingCallOffer): Promise<void> {
    if (this.state.phase !== 'idle' && this.state.phase !== 'ringing_incoming') {
      return;
    }

    const token = this.deps.createReservationToken();
    let reserved = false;

    this.setState({
      phase: 'reserving',
      dispatchId: offer.dispatch_id,
      callId: null,
      media: offer.media,
      errorMessage: null,
    });

    await this.deps.mediaBridge.stopRingtoneAndDismissPopup(offer.dispatch_id);

    try {
      const reservation = await this.deps.rpc.reserveCallAnswer({
        dispatchId: offer.dispatch_id,
        token,
      });
      if (reservation.error) {
        throw new Error('সেশন গ্রহণ করা যায়নি। আবার চেষ্টা করুন।');
      }
      if (reservation.data === 'held') {
        throw new Error('অন্য একজন সেশনটি গ্রহণ করছেন। সেশনটি খোলা থাকলে আবার চেষ্টা করুন।');
      }
      if (reservation.data !== 'reserved') {
        throw new Error(reservation.data === 'taken' ? 'অন্য একজন সেশনটি গ্রহণ করেছেন।' : 'রিকোয়েস্টটি আর উপলব্ধ নেই।');
      }
      reserved = true;

      const confirmed = await this.deps.rpc.confirmCallAnswer({
        dispatchId: offer.dispatch_id,
        token,
      });
      if (confirmed.error || !confirmed.data) {
        throw new Error(confirmed.error?.message || 'সেশন গ্রহণ নিশ্চিত করা যায়নি।');
      }

      const activeCallId = confirmed.data;
      await this.connectMediaAndActivate(activeCallId, offer.media);
    } catch (err) {
      if (reserved) {
        void this.deps.rpc.reserveCallAnswer({
          dispatchId: offer.dispatch_id,
          token,
          release: true,
        });
      }
      await this.safeCleanupMedia();
      this.setState({
        phase: 'idle',
        callId: null,
        dispatchId: null,
        media: null,
        errorMessage: err instanceof Error ? err.message : 'সেশন সংযুক্ত করা যায়নি।',
      });
      throw err;
    }
  }

  async rejectIncomingCall(dispatchId: string): Promise<void> {
    await this.deps.mediaBridge.stopRingtoneAndDismissPopup(dispatchId);
    await this.deps.rpc.rejectCall({ dispatchId });
    if (this.state.dispatchId === dispatchId) {
      this.setState({ phase: 'idle', callId: null, dispatchId: null, media: null, errorMessage: null });
    }
  }

  async connectMediaAndActivate(callId: string, media: CallMedia): Promise<void> {
    this.setState({ phase: 'connecting_media', callId, media, errorMessage: null });
    await this.deps.mediaBridge.startForegroundCallService({ callId, media });
    await this.applyDefaultAudioPolicy(media);

    const tokenResponse: AgoraTokenResponse = await this.deps.backendApi.requestCallMediaToken(callId);
    if (tokenResponse.provider === 'agora') {
      await this.deps.mediaBridge.joinAgora({
        appId: tokenResponse.appId,
        token: tokenResponse.token,
        channel: callId,
        uid: tokenResponse.uid,
        media,
      });
    } else {
      const turn = await this.deps.backendApi.requestTurnCredentials();
      await this.deps.mediaBridge.joinWebRtc({
        callId,
        media,
        iceServers: turn.iceServers,
      });
    }

    // cash_confirm_call is a repeating heartbeat in the live flow; call heartbeat() while remote media
    // is live. The server starts metering only after both sides have confirmed.
    await this.heartbeat();
    this.connectedAtMs = Date.now();
    this.setState({ phase: 'active', reconnectDeadlineMs: null });
    this.deps.events.emit('call:connected', {
      callId,
      media,
      provider: tokenResponse.provider,
    });
  }

  /** Live media heartbeat (every ~2.5 s while remote audio/video is live). Returns the server stop time in ms, if set. */
  async heartbeat(): Promise<number | null> {
    const callId = this.state.callId;
    if (!callId) return null;
    const { data, error } = await this.deps.rpc.confirmCall({ callId });
    if (error || typeof data !== 'string') return null;
    const deadline = Date.parse(data);
    return Number.isFinite(deadline) ? deadline : null;
  }

  notifyNetworkStatus(isConnected: boolean): void {
    this.deps.events.emit('network:changed', { isConnected });
    if (!isConnected && this.state.phase === 'active') {
      const graceMs = (this.deps.reconnectGraceSeconds ?? 18) * 1000;
      this.setState({
        phase: 'reconnecting',
        reconnectDeadlineMs: Date.now() + graceMs,
      });
    } else if (isConnected && this.state.phase === 'reconnecting') {
      this.setState({
        phase: 'active',
        reconnectDeadlineMs: null,
      });
    }
  }

  async endActiveCall(connected?: boolean): Promise<void> {
    const callId = this.state.callId;
    const dispatchId = this.state.dispatchId;
    const elapsedSeconds = this.connectedAtMs
      ? Math.max(0, Math.floor((Date.now() - this.connectedAtMs) / 1000))
      : 0;

    const wasOutgoingRequest = this.state.phase === 'ringing_outgoing' && !callId;
    this.setState({ phase: 'ending' });
    await this.safeCleanupMedia(dispatchId ?? undefined);

    // Live web: a connected call ends by call id; a guest request that was never answered ends by dispatch id.
    const target = callId ?? (wasOutgoingRequest ? dispatchId : null);
    // Live web always sends p_connected = Boolean(callId); the argument is kept for API compatibility.
    void connected;
    const isConnected = Boolean(callId);
    if (target) {
      // Double-retry mirrors live web `call-panel.tsx` reliability guarantee
      const first = await this.deps.rpc.endCall({ callId: target, connected: isConnected });
      if (first.error) {
        await this.deps.rpc.endCall({ callId: target, connected: isConnected });
      }
      this.deps.events.emit('call:settled', { callId: target, connectedSeconds: elapsedSeconds });
    }

    this.connectedAtMs = null;
    this.setState({
      phase: 'idle',
      callId: null,
      dispatchId: null,
      media: null,
      muted: false,
      proximityEnabled: false,
      reconnectDeadlineMs: null,
    });
  }

  private async safeCleanupMedia(dispatchId?: string): Promise<void> {
    await Promise.allSettled([
      this.deps.mediaBridge.stopRingtoneAndDismissPopup(dispatchId),
      this.deps.mediaBridge.leaveMedia(),
      this.deps.mediaBridge.setProximitySensorEnabled(false),
      this.deps.mediaBridge.setKeepScreenOn(false),
      this.deps.mediaBridge.stopForegroundCallService(),
    ]);
  }
}
