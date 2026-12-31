import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Paid live chat RPCs (supabase/sandbox/migrations/20261218000000_paid_chat.sql). Sandbox/staging only,
 * behind the server flag chat.paid_messages. The server re-checks every rule and is the only place money moves.
 */

export interface ChatStatus {
  role: 'a' | 'b';
  guestPricePaisa: number;
  listenerPricePaisa: number;
  listenerFreePerDay: number;
  maxWords: number;
  freeLeft: number;
  giftLeft?: number;
  callAudioOn?: boolean;
  callVideoOn?: boolean;
  giftOn?: boolean;
  giftPacks?: number[];
  balancePaisa: number;
  suspendedUntil: string | null;
  warnings: number;
  unread: number;
  requests: number;
}

export interface ConversationRow {
  conversation_id: string;
  other_id: string;
  other_nickname: string;
  other_avatar_url: string | null;
  status: 'requested' | 'active' | 'declined' | 'closed';
  requested_by_me: boolean;
  requested_at: string;
  last_message_at: string | null;
  last_preview: string | null;
  unread: number;
  message_blocked_by_me: boolean;
}

export interface ContactRow {
  user_id: string;
  nickname: string;
  avatar_url: string | null;
  online: boolean;
  conversation_id: string | null;
  status: ConversationRow['status'] | null;
}

export interface ChatMessage {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
}

export type SendResult =
  | { ok: true; duplicate: boolean; id: string; createdAt: string; chargedPaisa: number; free: boolean; freeLeft: number; balancePaisa: number }
  | { ok: false; error: 'contact_warning' | 'contact_suspended' | 'low_balance'; kind?: string; suspendedUntil?: string; needPaisa?: number; balancePaisa?: number };

export const CHAT_REPORT_CATEGORIES: ReadonlyArray<readonly [string, string]> = [
  ['harassment', 'হয়রানি বা গালাগালি'],
  ['sexual_content', 'যৌন বা অশ্লীল কথা'],
  ['contact_sharing', 'নম্বর বা বাইরের অ্যাপ চাইছে'],
  ['fraud', 'প্রতারণা বা টাকা চাওয়া'],
  ['blackmail', 'ব্ল্যাকমেইল বা হুমকি'],
  ['other', 'অন্য কিছু'],
];

function unwrap<T>({ data, error }: { data: T | null; error: { message: string; code?: string } | null }): T {
  if (error) throw error;
  return data as T;
}

export const chatApi = {
  status: async (s: SupabaseClient) => unwrap<ChatStatus>(await s.rpc('chat_status')),
  conversations: async (s: SupabaseClient) => unwrap<ConversationRow[]>(await s.rpc('chat_my_conversations')) ?? [],
  contacts: async (s: SupabaseClient) => unwrap<ContactRow[]>(await s.rpc('chat_contacts')) ?? [],
  knock: async (s: SupabaseClient, userId: string) => unwrap<string>(await s.rpc('chat_knock', { p_user: userId })),
  respond: async (s: SupabaseClient, conversationId: string, accept: boolean) =>
    unwrap<string>(await s.rpc('chat_respond', { p_conversation: conversationId, p_accept: accept })),
  close: async (s: SupabaseClient, conversationId: string) => { unwrap(await s.rpc('chat_close', { p_conversation: conversationId })); },
  messages: async (s: SupabaseClient, conversationId: string, before?: string) =>
    unwrap<ChatMessage[]>(await s.rpc('chat_messages', { p_conversation: conversationId, p_before: before ?? null, p_limit: 50 })) ?? [],
  send: async (s: SupabaseClient, conversationId: string, clientId: string, body: string) =>
    unwrap<SendResult>(await s.rpc('chat_send', { p_conversation: conversationId, p_client_id: clientId, p_body: body })),
  myBlocks: async (s: SupabaseClient) => unwrap<{ user_id: string; nickname: string; avatar_url: string | null; blocked_at: string }[]>(await s.rpc('chat_my_blocks')) ?? [],
  markRead: async (s: SupabaseClient, conversationId: string) => { await s.rpc('chat_mark_read', { p_conversation: conversationId }); },
  gift: async (s: SupabaseClient, conversationId: string, clientId: string, count: number) =>
    unwrap<{ ok: true; paidPaisa?: number; balancePaisa: number } | { ok: false; error: 'low_balance'; needPaisa: number }>(
      await s.rpc('chat_gift_send', { p_conversation: conversationId, p_client_id: clientId, p_count: count })),
  setMessageBlock: async (s: SupabaseClient, userId: string, blocked: boolean) => {
    unwrap(await s.rpc('chat_set_message_block', { p_user: userId, p_blocked: blocked }));
  },
  report: async (s: SupabaseClient, conversationId: string, messageId: string | null, category: string, details: string) =>
    unwrap<string>(await s.rpc('chat_report', { p_conversation: conversationId, p_message: messageId, p_category: category, p_details: details || null })),
};

const errors: Record<string, string> = {
  chat_low_balance: 'চ্যাট শুরু করতে অন্তত ৳১ ব্যালেন্স লাগবে।',
  chat_suspended: 'আপনার চ্যাট সাময়িকভাবে বন্ধ আছে।',
  chat_blocked: 'এই ব্যক্তির সাথে চ্যাট বন্ধ আছে।',
  chat_not_active: 'চ্যাটটি এখন চালু নেই। আবার বার্তা পাঠান।',
  chat_not_requested: 'অনুরোধটি আর নেই।',
  chat_empty: 'খালি মেসেজ পাঠানো যায় না।',
  chat_too_long: 'মেসেজ সর্বোচ্চ ১২০ শব্দের হতে পারে।',
  chat_too_many_requests: 'আজ অনেক অনুরোধ পাঠিয়েছেন। পরে চেষ্টা করুন।',
  chat_user_not_found: 'ব্যবহারকারী পাওয়া যায়নি।',
  chat_already_reported: 'আজ এটি আগেই রিপোর্ট করেছেন। আমরা দেখছি।',
  chat_details_required: 'বিস্তারিত লিখুন।',
  chat_not_found: 'চ্যাট পাওয়া যায়নি।',
  'feature_off': 'চ্যাট সুবিধা এখন চালু নেই।',
};

/** Server error → Bangla text for the person. */
export function chatErrorText(error: unknown): string {
  const m = (error as { message?: string } | null)?.message ?? '';
  const key = Object.keys(errors).find((k) => m.startsWith(k));
  if (key) return errors[key]!;
  if (m.includes('Account blocked')) return 'আপনার একাউন্ট এখন সীমিত।';
  return 'কাজটি হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।';
}
