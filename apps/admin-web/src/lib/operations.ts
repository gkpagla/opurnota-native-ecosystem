'use client';

import { getSupabase, isMissingFunction } from './supabase';

/**
 * Admin operations data access: KYC (sandbox RPCs in 20261214020000_admin_operations.sql)
 * and the live cash queue (public.admin_cash_requests / admin_review_cash, called exactly as the live admin does).
 * Every amount is integer paisa, shown as taka.
 */

export type Loaded<T> = { state: 'ok'; data: T } | { state: 'missing' } | { state: 'error'; message: string; code?: string };

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<Loaded<T>> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (isMissingFunction(error)) return { state: 'missing' };
  if (error) return { state: 'error', message: error.message, code: error.code };
  return { state: 'ok', data: data as T };
}

// KYC -----------------------------------------------------------------------------------------

export type KycStatus = 'pending' | 'approved' | 'rejected' | 'revoked';

export interface KycRow {
  id: string;
  listener_id: string;
  nickname: string | null;
  legal_name: string;
  date_of_birth: string;
  age: number;
  doc_type: 'nid' | 'passport' | 'birth_certificate' | 'driving_licence';
  doc_last4: string;
  status: KycStatus;
  submitted_at: string;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_reason: string | null;
  total: number;
}

export const DOC_TYPES: Record<KycRow['doc_type'], string> = {
  nid: 'NID',
  passport: 'Passport',
  birth_certificate: 'Birth certificate',
  driving_licence: 'Driving licence',
};

export const loadKycQueue = (status: KycStatus, offset: number) =>
  call<KycRow[]>('admin_kyc_queue', { p_status: status, p_offset: offset });

export const reviewKyc = (requestId: string, decision: 'approve' | 'reject', reason: string) =>
  call<null>('admin_review_kyc', { p_request: requestId, p_decision: decision, p_reason: reason });

export const revokeKyc = (listenerId: string, reason: string) =>
  call<null>('admin_revoke_kyc', { p_listener: listenerId, p_reason: reason });

/** Map of user id -> KYC verified. Empty map when the KYC migration is not applied yet. */
export async function loadKycStatus(userIds: string[]): Promise<Map<string, boolean> | null> {
  if (!userIds.length) return new Map();
  const result = await call<{ user_id: string; verified: boolean }[]>('admin_kyc_status', { p_users: userIds });
  if (result.state !== 'ok') return null;
  return new Map(result.data.map((row) => [row.user_id, row.verified]));
}

export function kycErrorText(message: string): string {
  if (message.includes('Reason required')) return 'A reason is required.';
  if (message.includes('not pending')) return 'This request is no longer pending. Refresh.';
  if (message.includes('18 or older')) return 'Under 18. Cannot approve.';
  if (message.includes('not KYC verified')) return 'This Listener is not KYC verified.';
  if (message.includes('Permission')) return 'You do not have permission for this action.';
  return 'Not saved. Please try again.';
}

// Cash queue (live) ---------------------------------------------------------------------------

export type CashKind = 'deposit' | 'withdrawal';

/** Shape of the live public.admin_cash_requests(p_kind, p_offset). */
export interface CashRequest {
  id: string;
  user_id: string;
  nickname: string | null;
  paisa: number;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  method: 'bkash' | 'nagad' | 'rocket' | null;
  account: string | null;
  ref: string | null;
  due_on: string | null;
  created_at: string;
  total: number;
}

export const METHODS = { bkash: 'bKash', nagad: 'Nagad', rocket: 'Rocket' } as const;

export const loadCashQueue = (kind: CashKind, offset: number) =>
  call<CashRequest[]>('admin_cash_requests_checked', { p_kind: kind, p_offset: offset });

/**
 * admin_review_cash_checked: payouts.manage + reason + the unchanged live admin_review_cash + audit, one transaction.
 * The live RPC still checks amount, due date and the TrxID format.
 */
export const reviewCash = (
  id: string, action: 'approved' | 'paid' | 'rejected', method: string | null, reference: string | null, reason: string,
) => call<null>('admin_review_cash_checked', { p_id: id, p_action: action, p_method: method, p_ref: reference, p_reason: reason });

/** Live payout days are the 10th, 20th and 30th (last day in February), in Dhaka time. */
export function isDue(dueOn: string | null): boolean {
  if (!dueOn) return true;
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Dhaka' }).format(new Date());
  return dueOn <= today;
}

export const TRX_PATTERN = '[A-Za-z0-9]{4,40}';

// App payouts (native Listener app, sandbox payout server 20261217000000_listener_payout.sql) ------------

export type AppPayoutStatus = 'pending' | 'approved' | 'paid' | 'rejected' | 'cancelled';

/** Shape of public.admin_payout_requests(p_status, p_offset). account_number is masked without payouts.manage. */
export interface AppPayoutRow {
  id: string;
  listener_id: string;
  nickname: string | null;
  legal_name: string | null;
  kyc_verified: boolean;
  blocked: boolean;
  method: 'bkash' | 'nagad' | 'bank';
  account_name: string;
  account_number: string;
  bank_name: string | null;
  branch: string | null;
  routing_number: string | null;
  shared_account: boolean;
  paisa: number;
  open_due_paisa: number;
  status: AppPayoutStatus;
  due_on: string;
  payable_now: boolean;
  ref: string | null;
  reason: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  paid_at: string | null;
  created_at: string;
  total: number;
}

export const APP_PAYOUT_METHODS = { bkash: 'bKash', nagad: 'Nagad', bank: 'Bank' } as const;

export const loadAppPayouts = (status: AppPayoutStatus, offset: number) =>
  call<AppPayoutRow[]>('admin_payout_requests', { p_status: status, p_offset: offset });

export const loadWalletWithdrawals = (status: AppPayoutStatus, offset: number) =>
  call<CashRequest[]>('admin_wallet_withdrawals_by_status', { p_status: status, p_offset: offset });

export const approveAppPayout = (id: string, reason: string) =>
  call<null>('admin_payout_approve', { p_id: id, p_reason: reason });

export const markAppPayoutPaid = (id: string, reference: string, reason: string) =>
  call<null>('admin_payout_mark_paid', { p_id: id, p_ref: reference, p_reason: reason });

export const rejectAppPayout = (id: string, reason: string) =>
  call<null>('admin_payout_reject', { p_id: id, p_reason: reason });

export interface AppPayoutSettings {
  min_paisa: number;
  max_paisa: number;
  max_open: number;
  new_account_hold_hours: number;
  kyc_required: boolean;
}

export const loadAppPayoutSettings = () => call<AppPayoutSettings>('admin_payout_settings');

export const saveAppPayoutSettings = (s: AppPayoutSettings, reason: string) =>
  call<null>('admin_payout_set_settings', {
    p_min_paisa: s.min_paisa, p_max_paisa: s.max_paisa, p_max_open: s.max_open,
    p_new_account_hold_hours: s.new_account_hold_hours, p_kyc_required: s.kyc_required, p_reason: reason,
  });

export function appPayoutErrorText(message: string): string {
  if (message.includes('Reason required')) return 'A reason is required.';
  if (message.includes('already processed')) return 'This request was already processed. Refresh.';
  if (message.includes('not due')) return 'The payout day has not arrived yet.';
  if (message.includes('reference already used')) return 'This TrxID was already used.';
  if (message.includes('Invalid payment reference')) return 'TrxID must be 4-40 English letters/digits.';
  if (message.includes('KYC required')) return 'Listener KYC is not verified. Cannot mark paid; cancel instead.';
  if (message.includes('account_blocked')) return 'Listener account is suspended/closed. Cannot mark paid.';
  if (message.includes('own payout')) return 'You cannot review your own payout.';
  if (message.includes('Permission')) return 'You do not have permission for this action.';
  return 'Not saved. Please try again.';
}
