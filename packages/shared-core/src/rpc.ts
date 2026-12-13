import type {
  CallAnswerReservation,
  CallMedia,
  CashRequestKind,
  IncomingCallOffer,
  OnlineListener,
  PayoutMethod,
} from './types';

export interface RpcErrorLike {
  message: string;
  code?: string;
}

export interface RpcResult<T> {
  data: T | null;
  error: RpcErrorLike | null;
}

/**
 * Minimal structural Supabase client contract so @opurnota/shared-core stays framework-agnostic
 * across Next.js, Expo/React Native, and Node parity tests.
 */
export interface SupabaseRpcClientLike {
  rpc<T = unknown>(
    fn: string,
    args?: Record<string, unknown>,
  ): PromiseLike<RpcResult<T>>;
}

/**
 * Locked Live Financial & Call RPC Contract.
 * Mirrors deployed Supabase RPC names and argument signatures 1:1.
 * NEVER alters server-side financial rules or rounding.
 */
export function createLiveRpcAdapter(client: SupabaseRpcClientLike) {
  return {
    onlineListenersByMedia(): PromiseLike<RpcResult<OnlineListener[]>> {
      return client.rpc<OnlineListener[]>('online_listeners_by_media');
    },

    /** Returns the dispatch (request) id, not a call id. The call id appears on cash_dispatches once a listener accepts. */
    startCall(params: { media: CallMedia; expectedPaisa: number }): PromiseLike<RpcResult<string>> {
      return client.rpc<string>('cash_start_call', {
        p_media: params.media,
        p_expected_paisa: params.expectedPaisa,
      });
    },

    /** `callId` is the call id when connected is true (default), otherwise the dispatch id. */
    endCall(params: { callId: string; connected?: boolean }): PromiseLike<RpcResult<unknown>> {
      const args: Record<string, unknown> = { p_id: params.callId };
      if (typeof params.connected === 'boolean') {
        args.p_connected = params.connected;
      }
      return client.rpc('cash_end_call', args);
    },

    /** Media heartbeat. Returns the server stop time (ISO) once both sides are live, null before that. */
    confirmCall(params: { callId: string }): PromiseLike<RpcResult<string | null>> {
      return client.rpc<string | null>('cash_confirm_call', { p_call: params.callId });
    },

    /** Live RPC returns a set (array) with at most one ringing offer. */
    checkIncomingCall(): PromiseLike<RpcResult<IncomingCallOffer[]>> {
      return client.rpc<IncomingCallOffer[]>('cash_incoming');
    },

    reserveCallAnswer(params: {
      dispatchId: string;
      token: string;
      release?: boolean;
    }): PromiseLike<RpcResult<CallAnswerReservation>> {
      const args: Record<string, unknown> = {
        p_dispatch: params.dispatchId,
        p_token: params.token,
      };
      if (params.release) args.p_release = true;
      return client.rpc<CallAnswerReservation>('cash_reserve_call_answer', args);
    },

    confirmCallAnswer(params: {
      dispatchId: string;
      token: string;
    }): PromiseLike<RpcResult<string>> {
      return client.rpc<string>('cash_confirm_call_answer', {
        p_dispatch: params.dispatchId,
        p_token: params.token,
      });
    },

    rejectCall(params: { dispatchId: string }): PromiseLike<RpcResult<unknown>> {
      return client.rpc('cash_answer_call', {
        p_dispatch: params.dispatchId,
        p_accept: false,
      });
    },

    createCashRequest(params: {
      id: string;
      kind: CashRequestKind;
      paisa: number;
      method: PayoutMethod | null;
      account: string | null;
    }): PromiseLike<RpcResult<unknown>> {
      return client.rpc('cash_request', {
        p_id: params.id,
        p_kind: params.kind,
        p_paisa: params.paisa,
        p_method: params.method,
        p_account: params.account,
      });
    },

    sendSupportMessage(params: {
      userId: string;
      kind: 'message' | 'report' | 'withdrawal' | 'deposit';
      body: string;
    }): PromiseLike<RpcResult<unknown>> {
      return client.rpc('send_support_message', {
        p_user_id: params.userId,
        p_kind: params.kind,
        p_body: params.body,
      });
    },

    markSupportRead(params: {
      userId: string;
      latestMessageId: number;
    }): PromiseLike<RpcResult<unknown>> {
      return client.rpc('mark_support_read', {
        p_user: params.userId,
        p_message: params.latestMessageId,
      });
    },
  };
}
