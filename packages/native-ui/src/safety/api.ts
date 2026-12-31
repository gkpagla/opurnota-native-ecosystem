import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReportCategory, SessionKind } from '@opurnota/shared-core';

/**
 * Calls the sandbox safety RPCs (supabase/sandbox/migrations/20261215000000_safety_rating_report_block.sql).
 * The server re-checks every rule. Not applied to production until GK approves that migration.
 */

export interface RateableSessionRow {
  session_kind: SessionKind;
  session_id: string;
  listener_id: string;
  listener_nickname: string;
  ended_at: string;
}

export interface BlockedRow {
  user_id: string;
  nickname: string;
  avatar_url: string | null;
  blocked_at: string;
}

export interface CallBlockRow extends BlockedRow {
  audio: boolean;
  video: boolean;
}

export interface OnlineListenerRow {
  id: string;
  nickname: string;
  avatar_url: string | null;
  is_busy: boolean;
  accepts_audio: boolean;
  accepts_video: boolean;
}

/** Server error text → message for the person (Bengali, like the rest of the app). */
export function safetyErrorText(error: { message?: string; code?: string } | null): string {
  const m = error?.message ?? '';
  if (error?.code === '23505' && m.includes('Already sent')) return 'আপনার উত্তর আগেই জমা হয়েছে।';
  if (error?.code === '23505') return m.includes('rated') ? 'এই সেশনে রেটিং দেওয়া হয়ে গেছে।' : 'আজ এই ব্যবহারকারীকে আগেই রিপোর্ট করেছেন। আমরা দেখছি।';
  if (error?.code === '42883' || error?.code === 'PGRST202') return 'এই সুবিধা এখনো চালু হয়নি।';
  if (m.includes('window')) return 'রেটিং দেওয়ার সময় (৭ দিন) শেষ।';
  if (error?.code === '42501') return 'এই কাজটি এখন করা যাচ্ছে না।';
  return 'সমস্যা হয়েছে, আবার চেষ্টা করুন।';
}

async function call<T>(supabase: SupabaseClient, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw Object.assign(new Error(safetyErrorText(error)), { code: error.code });
  return data as T;
}

export type BlockReasonCode = 'none' | 'rude' | 'obscene' | 'annoying' | 'other';
/** Reasons the other person is told (the server maps the code to these words; typed text stays with admin). */
export const BLOCK_REASON_CHOICES: { code: Exclude<BlockReasonCode, 'none'>; label: string }[] = [
  { code: 'rude', label: 'ভালোভাবে কথা বলেননি' },
  { code: 'obscene', label: 'অশালীন কথা বা অনুরোধ' },
  { code: 'annoying', label: 'বারবার বিরক্ত করা' },
  { code: 'other', label: 'অন্য কারণ' },
];

export const safetyApi = {
  /** One block action with an optional reason (live-sql/100). Falls back to the old calls if the server part is not live yet. */
  blockWithReason: async (s: SupabaseClient, userId: string, o: { audio: boolean; video: boolean; chat: boolean; code: BlockReasonCode; note: string }) => {
    const { error } = await s.rpc('safety_block_with_reason', {
      p_user: userId, p_audio: o.audio, p_video: o.video, p_chat: o.chat, p_code: o.code, p_note: o.note.trim() || null,
    });
    if (!error) return;
    if (error.code === '42883' || error.code === 'PGRST202') {
      if (o.audio || o.video) await call<void>(s, 'safety_set_call_block', { p_user: userId, p_audio: o.audio, p_video: o.video });
      if (o.chat) await call<void>(s, 'chat_set_message_block', { p_user: userId, p_blocked: true });
      return;
    }
    throw Object.assign(new Error(safetyErrorText(error)), { code: error.code });
  },
  blockUser: (s: SupabaseClient, userId: string) => call<void>(s, 'safety_block_user', { p_user: userId }),
  unblockUser: (s: SupabaseClient, userId: string) => call<void>(s, 'safety_unblock_user', { p_user: userId }),
  myBlocks: (s: SupabaseClient) => call<BlockedRow[]>(s, 'safety_my_blocks'),
  /** Audio and video are separate switches (20261218000100). (false,false) removes the call block. */
  setCallBlock: (s: SupabaseClient, userId: string, audio: boolean, video: boolean) =>
    call<void>(s, 'safety_set_call_block', { p_user: userId, p_audio: audio, p_video: video }),
  myCallBlocks: (s: SupabaseClient) => call<CallBlockRow[]>(s, 'safety_my_call_blocks'),
  /** Private after-call answer, only admin sees it (live-sql/52). kind: liked | disliked. */
  callFeedback: (s: SupabaseClient, dispatchId: string, kind: 'liked' | 'disliked') =>
    call<void>(s, 'safety_call_feedback', { p_dispatch: dispatchId, p_kind: kind }),
  canInteract: (s: SupabaseClient, otherId: string) => call<boolean>(s, 'safety_can_interact', { p_other: otherId }),
  /** Use instead of live online_listeners_by_media() so blocked Listeners never show. */
  onlineListeners: (s: SupabaseClient) => call<OnlineListenerRow[]>(s, 'safety_online_listeners_by_media'),
  rateableSessions: (s: SupabaseClient) => call<RateableSessionRow[]>(s, 'safety_rateable_sessions'),
  rateSession: (s: SupabaseClient, kind: SessionKind, sessionId: string, stars: number, comment: string | null) =>
    call<string>(s, 'safety_rate_session', { p_session_kind: kind, p_session_id: sessionId, p_stars: stars, p_comment: comment }),
  listenerRating: async (s: SupabaseClient, listenerId: string) => {
    const rows = await call<{ average: number | null; total: number }[]>(s, 'safety_listener_rating', { p_listener: listenerId });
    return rows[0] ?? { average: null, total: 0 };
  },
  report: (s: SupabaseClient, input: {
    userId: string; category: ReportCategory; details?: string | null; sessionKind?: SessionKind | null; sessionId?: string | null; alsoBlock?: boolean;
  }) => call<string>(s, 'safety_report_user', {
    p_user: input.userId, p_category: input.category, p_details: input.details ?? null,
    p_session_kind: input.sessionKind ?? null, p_session_id: input.sessionId ?? null, p_also_block: input.alsoBlock ?? false,
  }),
};
