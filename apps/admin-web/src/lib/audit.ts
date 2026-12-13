'use client';

import { getSupabase } from './supabase';

export type ClientAuditAction =
  | 'account.suspend'
  | 'account.unsuspend'
  | 'account.verify'
  | 'account.unverify'
  | 'rate.customer_set'
  | 'rate.listener_set'
  | 'notice.publish'
  | 'cash.deposit_approve'
  | 'cash.deposit_reject'
  | 'cash.withdrawal_paid'
  | 'cash.withdrawal_reject'
  | 'wallet.credit';

/**
 * Records an action done through an existing live RPC (which we do not modify).
 * Best effort: returns false when the audit RPC is missing or fails, and the caller shows a warning.
 */
export async function recordClientAudit(entry: {
  action: ClientAuditAction;
  targetType: string;
  targetId: string;
  reason: string;
  before?: unknown;
  after?: unknown;
}): Promise<boolean> {
  const { error } = await getSupabase().rpc('admin_record_audit', {
    p_action: entry.action,
    p_target_type: entry.targetType,
    p_target_id: entry.targetId,
    p_reason: entry.reason,
    p_before: entry.before ?? null,
    p_after: entry.after ?? null,
  });
  return !error;
}
