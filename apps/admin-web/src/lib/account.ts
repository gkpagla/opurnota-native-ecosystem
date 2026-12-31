'use client';

import { getSupabase } from './supabase';
import { addDays, dhakaToday, monthStart } from './finance';

/** Main Account RPCs (live-sql/67_main_account.sql). Amounts are integer paisa. Reads need finance.read, writes finance.export. */
export type Loaded<T> = { ok: true; data: T } | { ok: false; message: string };

export async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<Loaded<T>> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (error) return { ok: false, message: /does not exist|schema cache/i.test(error.message) ? 'Main Account database update (SQL 67) is not applied yet.' : error.message };
  return { ok: true, data: data as T };
}

export interface Overview {
  from: string; to: string;
  income: { calls: number; booking: number; penalty: number; chat: number; video_chat: number; sms_gift: number; story: number; referral: number; other: number; advance_booking: number; free_minutes: number; total: number };
  expenses: { direct_cost: number; rewards: number; gifts: number; monthly_paid: number; daily: number; test_purpose: number; bonus: number; marketing: number; total: number };
  test: { test_spent: number; listener_part: number; platform_part: number; other_part: number; test_unspent: number; untagged_unspent: number; reset_taken_back: number;
    bonus_spent: number; bonus_listener_part: number; bonus_platform_part: number; bonus_other_part: number; bonus_unspent: number; bonus_reset_taken_back: number; bonus_to_listeners: number };
  admin_balance: { added: number; removed: number };
  net_profit: number;
  owed: { listener_wallets: number; guest_wallets: number; other_wallets: number; reward_held: number; dues_open: number; total: number;
    pending_withdrawals: { web_paisa: number; web_count: number; app_paisa: number; app_count: number } };
}
export interface Check { wallets_paisa: number; ledger_paisa: number; difference_paisa: number; users_off: number; ok: boolean }
export interface Category { id: number; name: string }
export interface MonthlyRow { id: string; title: string; category: string | null; amount_paisa: number; due_day: number; active: boolean; paid_paisa: number | null; paid_on: string | null; state: 'paid' | 'overdue' | 'due_soon' | 'upcoming' }
export interface DailyRow { id: string; spent_on: string; amount_paisa: number; category: string | null; note: string | null; created_at: string; bill_path: string | null }

export interface Flow { from: string; to: string; deposits: number; guest_spending: number; listener_pay_calls: number; listener_pay_sessions: number; listener_pay_booking: number; listener_pay_other: number; refunds: number; withdrawals_requested: number; withdrawals_returned: number; referral_bonus: number; rewards: number; admin_added: number; admin_removed: number; booking_penalty_dues: number; other: number; wallet_change: number; withdrawals_paid_info: number }
export interface AdjustmentRow { id: number; user_id: string; nickname: string | null; created_at: string; paisa: number; note: string; tag: 'bkash' | 'test' | 'bonus' | null }
export interface AdjustmentSummary { bkash: number; bkash_count: number; test: number; test_count: number; bonus: number; bonus_count: number; untagged: number; untagged_count: number; total: number; count: number }
export interface TrendRow { month: string; income: number; expenses: number }

export type PeriodKey = 'today' | 'month' | 'last' | 'custom';
export function periodRange(k: Exclude<PeriodKey, 'custom'>): { from: string; to: string } {
  const t = dhakaToday();
  if (k === 'today') return { from: t, to: t };
  if (k === 'month') return { from: monthStart(t), to: t };
  const e = addDays(monthStart(t), -1);
  return { from: monthStart(e), to: e };
}
export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: 'today', label: 'Today' }, { key: 'month', label: 'This month' }, { key: 'last', label: 'Last month' }, { key: 'custom', label: 'Custom' },
];
export const loadOverview = (from: string, to: string) => rpc<Overview>('admin_account_overview', { p_from: from, p_to: to });

export interface WithdrawPaidRow { id: string; source: 'web' | 'app'; user_id: string; name: string; paisa: number; method: string | null; account: string | null; ref: string | null; requested_at: string; paid_at: string }
export interface WithdrawPaid { from: string; to: string; paid_total: number; paid_count: number; paid_web: number; paid_app: number; pending_total: number; pending_count: number; full_account: boolean; rows: WithdrawPaidRow[] }
export interface PendingWithdrawRow { id: string; source: 'web' | 'app'; user_id: string; name: string; paisa: number; method: string | null; account: string | null; due_on: string | null; requested_at: string }
export interface PendingWithdraw { pending_total: number; pending_count: number; full_account: boolean; rows: PendingWithdrawRow[] }
export interface BalanceRow { user_id: string; name: string; balance: number; last_at: string | null; pending_withdrawal: number | null }
export interface Balances { role: 'guest' | 'listener'; total: number; people: number; rows: BalanceRow[] }
export interface IncomeRow { id: string; source: string; note: string | null; paisa: number; at: string; guest: string | null; listener: string | null }
export interface IncomeList { total: number; by_source: Record<string, number>; count: number; rows: IncomeRow[] }
export interface ExpenseRow { id: string; type: 'monthly' | 'daily' | 'test' | 'bonus' | 'marketing'; guest: string | null; listener: string | null; media: string | null; seconds: number | null; name: string; who: string | null; note: string | null; paisa: number; at: string; day: string; ref: string | null }
export interface ExpenseList { total: number; by_type: Record<string, number>; count: number; rows: ExpenseRow[] }
