export type UserRole = 'a' | 'b' | 'admin';
export type CallMedia = 'audio' | 'video';
export type CashRequestKind = 'deposit' | 'withdrawal';
export type PayoutMethod = 'bkash' | 'nagad' | 'rocket';
export type CashRequestStatus = 'pending' | 'approved' | 'paid' | 'rejected';

export interface Profile {
  id: string;
  nickname: string;
  role: UserRole;
  language: string;
  avatar_url?: string | null;
  is_verified?: boolean;
  blocked?: boolean;
}

export interface OnlineListener {
  id: string;
  nickname: string;
  avatar_url: string | null;
  is_busy: boolean;
  accepts_audio: boolean;
  accepts_video: boolean;
}

export interface CashRate {
  media: CallMedia;
  customer_paisa: number;
  listener_paisa: number;
}

export interface CashRequestRecord {
  id: string;
  paisa: number;
  status: CashRequestStatus;
  created_at: string;
  ref: string | null;
  due_on: string | null;
}

export interface CashLedgerEntry {
  id: number;
  kind: 'deposit' | 'charge' | 'earning' | 'adjustment' | 'withdrawal' | 'refund' | 'bonus';
  paisa: number;
  created_at: string;
  note: string;
  source?: string | null;
}

/** One row of public.cash_offers, as returned by the live `cash_incoming` RPC (SETOF, at most one row). */
export interface IncomingCallOffer {
  dispatch_id: string;
  listener_id: string;
  caller_id: string;
  media: CallMedia;
  expires_at: string;
  state: string;
}

/** Live `cash_reserve_call_answer` results. */
export type CallAnswerReservation = 'reserved' | 'held' | 'taken' | 'unavailable' | 'released';

export type AgoraTokenResponse =
  | { provider: 'webrtc' }
  | { provider: 'agora'; appId: string; uid: number; token: string };

export interface TurnCredentialsResponse {
  iceServers: Array<{
    urls: string | string[];
    username?: string;
    credential?: string;
  }>;
}

export interface PublicPushConfigResponse {
  publicKey: string | null;
}
