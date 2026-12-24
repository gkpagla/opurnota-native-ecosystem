'use client';

import { getSupabase, isMissingFunction } from './supabase';

/**
 * Paid live chat admin RPCs (supabase/sandbox/migrations/20261218000000_paid_chat.sql).
 * Prices in integer paisa. Every change needs a reason and goes to the audit log (server side).
 */

export type Loaded<T> = { state: 'ok'; data: T } | { state: 'missing' } | { state: 'error'; message: string };

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<Loaded<T>> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (isMissingFunction(error)) return { state: 'missing' };
  if (error) return { state: 'error', message: error.message };
  return { state: 'ok', data: data as T };
}

export interface ChatSettingsRow {
  guestPricePaisa: number;
  listenerPricePaisa: number;
  listenerFreePerDay: number;
  maxWords: number;
  suspensionDays: number;
  warnFirst: boolean;
  updatedAt: string;
  flagOn: boolean;
}

export interface ChatSummary {
  messagesToday: number;
  revenueTodayPaisa: number;
  revenue30dPaisa: number;
  activeChats: number;
  openReports: number;
  activeSuspensions: number;
  violations7d: number;
}

export interface ChatReportRow {
  id: string;
  created_at: string;
  category: string;
  details: string | null;
  message_body: string | null;
  reporter_id: string;
  reporter_name: string | null;
  reported_id: string;
  reported_name: string | null;
  reported_role: 'a' | 'b';
  status: 'open' | 'actioned' | 'dismissed';
  review_note: string | null;
  reviewed_at: string | null;
  reported_violations: number;
  reported_suspended_until: string | null;
}

export interface ChatViolationRow {
  id: number;
  created_at: string;
  user_id: string;
  nickname: string | null;
  role: 'a' | 'b';
  kind: 'number' | 'email' | 'link' | 'app';
  body: string;
  outcome: 'warning' | 'suspended';
}

export interface ChatSuspensionRow {
  id: number;
  user_id: string;
  nickname: string | null;
  role: 'a' | 'b';
  starts_at: string;
  ends_at: string;
  reason: string;
  automatic: boolean;
  lifted_at: string | null;
  lift_reason: string | null;
}

export const loadChatSettings = () => call<ChatSettingsRow>('admin_chat_settings');
export const loadChatSummary = () => call<ChatSummary>('admin_chat_summary');
export const loadChatReports = (status: 'open' | 'actioned' | 'dismissed' | 'all') => call<ChatReportRow[]>('admin_chat_reports', { p_status: status, p_limit: 200 });
export const loadChatViolations = () => call<ChatViolationRow[]>('admin_chat_violations', { p_limit: 200 });
export const loadChatSuspensions = (activeOnly: boolean) => call<ChatSuspensionRow[]>('admin_chat_suspensions', { p_active_only: activeOnly });

export const saveChatSettings = (s: Pick<ChatSettingsRow, 'guestPricePaisa' | 'listenerPricePaisa' | 'listenerFreePerDay' | 'maxWords' | 'suspensionDays' | 'warnFirst'>, reason: string) =>
  call<null>('admin_chat_set_settings', {
    p_guest_price_paisa: s.guestPricePaisa, p_listener_price_paisa: s.listenerPricePaisa, p_listener_free_per_day: s.listenerFreePerDay,
    p_max_words: s.maxWords, p_suspension_days: s.suspensionDays, p_warn_first: s.warnFirst, p_reason: reason,
  });
export const reviewChatReport = (id: string, status: 'actioned' | 'dismissed', reason: string) =>
  call<null>('admin_chat_review_report', { p_report: id, p_status: status, p_reason: reason });
export const chatReportAction = (id: string, action: 'chat_suspend' | 'ban' | 'separate', target: string, reason: string) =>
  call<unknown>('admin_chat_report_action', { p_report: id, p_action: action, p_target: target, p_reason: reason });
export const suspendChat = (userId: string, days: number, reason: string) => call<number>('admin_chat_suspend', { p_user: userId, p_days: days, p_reason: reason });
export const liftChatSuspension = (userId: string, reason: string) => call<number>('admin_chat_lift_suspension', { p_user: userId, p_reason: reason });

export const CHAT_CATEGORY_LABELS: Record<string, string> = {
  harassment: 'Hoyrani / galagali', sexual_content: 'Joun / oshlil', contact_sharing: 'Number / baire app chaise',
  fraud: 'Protarona', blackmail: 'Blackmail / humki', unauthorized_recording: 'Recording', illegal_activity: 'Beaini', other: 'Onno',
};
export const CHAT_KIND_LABELS: Record<ChatViolationRow['kind'], string> = { number: 'Number/digit', email: 'Email', link: 'Link', app: 'Baire app' };

export function chatAdminErrorText(message: string): string {
  if (message.includes('Reason required')) return 'Enter a reason (at least 5 characters).';
  if (message.includes('Permission')) return 'You do not have permission for this action.';
  if (message.includes('No active chat suspension')) return 'This user has no active chat suspension.';
  if (message.includes('Days 1-365')) return 'Days must be 1 to 365.';
  return 'Could not save. Please try again.';
}
