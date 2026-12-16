'use client';

import { getSupabase, isMissingFunction } from './supabase';

/**
 * Admin client for the V3 reward and referral RPCs (PR 8, supabase/sandbox/v3/003_rewards_referrals_consent.sql).
 * Every amount is integer paisa, shown as taka. Decisions: docs/decisions/v3-decisions.md (D1, D5, D6, D7, D11).
 */

export type RewardStatus = 'held' | 'released' | 'reversed';
export type RewardSource = 'task' | 'referral';
export type ReleaseBlock = 'hold' | 'flag_off' | 'kyc' | 'blocked' | null;

export interface RewardRow {
  id: string;
  listener_id: string;
  listener_nickname?: string | null;
  kyc_verified?: boolean | null;
  release_blocked_reason?: ReleaseBlock;
  source_kind: RewardSource;
  source_id: string;
  amount_paisa: number;
  status: RewardStatus;
  hold_until: string;
  created_at: string;
  released_at: string | null;
  reversed_at: string | null;
  reversed_reason: string | null;
}

export interface RewardSettings {
  hold_days: number;
  referral_window_days: number;
  direct_expense_per_minute_paisa: number;
  referral_share_bps: number;
  updated_at: string;
}

export interface TaskRow {
  id: string;
  title_bn: string;
  track: string;
  reward_kind: 'none' | 'badge' | 'cash';
  reward_paisa: number | null;
  active: boolean;
  max_participants: number | null;
  deadline_at: string | null;
}

export interface TaskQueueRow {
  participation_id: string;
  task_id: string;
  task_title_bn: string;
  listener_id: string;
  listener_nickname: string | null;
  status: string;
  proof: string | null;
  usage_consent: boolean;
  appeal_text: string | null;
  submitted_at: string | null;
}

export interface ReferralRow {
  referred_guest_id: string;
  guest_nickname: string | null;
  referrer_listener_id: string;
  referrer_nickname: string | null;
  referrer_kyc_verified: boolean | null;
  code: string;
  registered_at: string;
  window_end: string;
  settled_at: string | null;
}

export interface ReferralPreview {
  window_end: string;
  usage_paisa: number;
  listener_paisa: number;
  expense_paisa: number;
  refund_paisa: number;
  contribution_paisa: number;
  reward_paisa: number;
}

export type Loaded<T> = { state: 'ok'; data: T } | { state: 'missing' } | { state: 'error'; message: string };

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<Loaded<T>> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (isMissingFunction(error)) return { state: 'missing' };
  if (error) return { state: 'error', message: error.message };
  return { state: 'ok', data: data as T };
}

/** Prefers v3_admin_reward_list (nickname, KYC, why-not-released); falls back to v3_admin_rewards. */
export async function loadRewards(status: RewardStatus | null): Promise<Loaded<RewardRow[]>> {
  const rich = await call<RewardRow[]>('v3_admin_reward_list', { p_status: status });
  if (rich.state !== 'missing') return rich;
  return call<RewardRow[]>('v3_admin_rewards', { p_status: status });
}

export const loadRewardSettings = () => call<RewardSettings[]>('v3_admin_reward_settings');
export const loadTasks = () => call<TaskRow[]>('v3_admin_tasks');
export const loadTaskQueue = () => call<TaskQueueRow[]>('v3_admin_task_queue');
export const loadReferrals = (settled: boolean | null) => call<ReferralRow[]>('v3_admin_referrals', { p_settled: settled });
export const previewReferral = (guestId: string) => call<ReferralPreview[]>('v3_admin_referral_preview', { p_referred: guestId });

export function saveRewardSettings(value: Omit<RewardSettings, 'updated_at'>, reason: string) {
  return call<null>('v3_admin_set_reward_settings', {
    p_hold_days: value.hold_days,
    p_referral_window_days: value.referral_window_days,
    p_direct_expense_per_minute_paisa: value.direct_expense_per_minute_paisa,
    p_referral_share_bps: value.referral_share_bps,
    p_reason: reason,
  });
}

export const setTaskReward = (taskId: string, kind: TaskRow['reward_kind'], paisa: number | null, reason: string) =>
  call<null>('v3_admin_set_task_reward', { p_task_id: taskId, p_reward_kind: kind, p_reward_paisa: paisa, p_reason: reason });

export const reviewTask = (participationId: string, approve: boolean, reason: string) =>
  call<null>('v3_admin_review_task', { p_participation_id: participationId, p_approve: approve, p_reason: reason });

export const reverseReward = (rewardId: string, reason: string) =>
  call<null>('v3_admin_reverse_reward', { p_reward_id: rewardId, p_reason: reason });

export const releaseDueRewards = (reason: string) => call<number>('v3_admin_release_due_rewards', { p_reason: reason });

export const settleReferral = (guestId: string, reason: string) =>
  call<number>('v3_admin_settle_referral', { p_referred: guestId, p_reason: reason });

/** Maps V3 error codes (raised as text) to short Banglish messages. */
export function rewardErrorText(message: string): string {
  if (message.includes('reason_required')) return 'A reason is required (min 5 characters).';
  if (message.includes('not_held')) return 'Only held rewards can be reversed.';
  if (message.includes('window_not_over')) return 'The referral window has not ended yet.';
  if (message.includes('already_settled')) return 'This referral is already settled.';
  if (message.includes('not_referred')) return 'This Guest is not part of any referral.';
  if (message.includes('task_not_found')) return 'Task not found.';
  if (message.includes('invalid_transition')) return 'This task cannot be reviewed right now.';
  if (message.includes('admin_required')) return 'An MFA-verified admin is required.';
  return 'Not saved. Please try again.';
}

export const BLOCK_TEXT: Record<Exclude<ReleaseBlock, null>, string> = {
  hold: 'Hold cholche',
  flag_off: 'Flag OFF (locked)',
  kyc: 'KYC baki',
  blocked: 'Account blocked',
};
