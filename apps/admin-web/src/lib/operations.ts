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
  if (message.includes('Reason required')) return 'Karon lagbe.';
  if (message.includes('not pending')) return 'Ei request ar pending nei. Refresh korun.';
  if (message.includes('18 or older')) return '18 bochorer kom boyosh. Approve kora jabe na.';
  if (message.includes('not KYC verified')) return 'Ei listener KYC verified na.';
  if (message.includes('Permission')) return 'Apnar ei kajer permission nei.';
  return 'Save hoyni. Abar try korun.';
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
  call<CashRequest[]>('admin_cash_requests', { p_kind: kind, p_offset: offset });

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
