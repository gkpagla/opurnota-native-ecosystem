'use client';

import { getSupabase, isMissingFunction } from './supabase';

/**
 * Finance reports and settlement (read-only). RPCs in
 * supabase/sandbox/migrations/20261216000000_finance_reports.sql:
 *   admin_finance_report(p_from, p_to, p_bucket 'day' | 'month')  (finance.read)
 *   admin_finance_summary(p_from, p_to) -> jsonb                    (finance.read)
 *   admin_finance_settlement(p_from, p_to)                          (finance.read)
 *   admin_finance_log_export(p_report, p_from, p_to, p_rows)        (finance.export, audit log)
 * Every amount is integer paisa. Dates are Asia/Dhaka calendar days (YYYY-MM-DD).
 */

export type Loaded<T> = { state: 'ok'; data: T } | { state: 'missing' } | { state: 'error'; message: string; code?: string };

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<Loaded<T>> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (isMissingFunction(error)) return { state: 'missing' };
  if (error) return { state: 'error', message: error.message, code: error.code };
  return { state: 'ok', data: data as T };
}

export type Bucket = 'day' | 'month';

export interface ReportRow {
  period: string;
  guest_spend_paisa: number;
  guest_refund_paisa: number;
  listener_earning_paisa: number;
  platform_paisa: number;
  penalty_paisa: number;
  due_created_paisa: number;
  due_recovered_paisa: number;
  listener_gift_paisa: number;
  reward_released_paisa: number;
  reward_cost_paisa: number;
  admin_credit_paisa: number;
  topup_paisa: number;
  payout_requested_paisa: number;
  payout_paid_paisa: number;
  payout_returned_paisa: number;
  paid_minutes: number;
  direct_expense_paisa: number;
}

export interface FinanceSummary {
  from: string;
  to: string;
  totals: {
    spend: number; refund: number; earning: number; platform: number; penalty: number; due_created: number;
    due_recovered: number; gift: number; reward_released: number; reward_cost: number; credit: number; topup: number;
    requested: number; paid: number; returned: number; minutes: number; expense: number;
  };
  open: {
    guest_wallets_paisa: number;
    listener_wallets_paisa: number;
    payout_pending_paisa: number;
    payout_pending_count: number;
    due_open_paisa: number;
    reward_held_paisa: number;
  };
  profit: {
    contribution_paisa: number;
    share_bps: number;
    reward_limit_paisa: number;
    reward_cost_paisa: number;
    within_limit: boolean;
    expense_per_minute_paisa: number;
    net_result_paisa: number;
  };
  sources: { rewards: boolean; booking: boolean };
}

export interface SettlementRow {
  listener_id: string;
  nickname: string;
  earning_paisa: number;
  gift_paisa: number;
  reward_released_paisa: number;
  booking_adjustment_paisa: number;
  payout_requested_paisa: number;
  payout_paid_paisa: number;
  payout_pending_paisa: number;
  balance_paisa: number;
  due_open_paisa: number;
  kyc_verified: boolean;
}

/** bigint columns can arrive as strings from PostgREST; make every number a JS number. */
function numbers<T extends object>(row: T): T {
  const out: Record<string, unknown> = { ...(row as Record<string, unknown>) };
  for (const [key, value] of Object.entries(out)) {
    if (typeof value === 'string' && /_paisa$|^paid_minutes$/.test(key)) out[key] = Number(value);
  }
  return out as T;
}

export async function loadReport(from: string, to: string, bucket: Bucket): Promise<Loaded<ReportRow[]>> {
  const result = await call<ReportRow[]>('admin_finance_report', { p_from: from, p_to: to, p_bucket: bucket });
  return result.state === 'ok' ? { state: 'ok', data: (result.data ?? []).map(numbers) } : result;
}

export const loadSummary = (from: string, to: string) =>
  call<FinanceSummary>('admin_finance_summary', { p_from: from, p_to: to });

export async function loadSettlement(from: string, to: string): Promise<Loaded<SettlementRow[]>> {
  const result = await call<SettlementRow[]>('admin_finance_settlement', { p_from: from, p_to: to });
  return result.state === 'ok' ? { state: 'ok', data: (result.data ?? []).map(numbers) } : result;
}

export type ExportReport = 'daily' | 'monthly' | 'settlement' | 'summary';

export const logExport = (report: ExportReport, from: string, to: string, rows: number) =>
  call<null>('admin_finance_log_export', { p_report: report, p_from: from, p_to: to, p_rows: rows });

// Dates ---------------------------------------------------------------------------------------

const dhakaDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Today in Dhaka as YYYY-MM-DD. */
export function dhakaToday(now = new Date()): string {
  return dhakaDay.format(now);
}

export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function monthStart(day: string): string {
  return `${day.slice(0, 8)}01`;
}

/** Inclusive day count between two YYYY-MM-DD dates. */
export function dayCount(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
}

// CSV -----------------------------------------------------------------------------------------

/** Paisa as a plain taka number for spreadsheets (e.g. 1250 -> "12.50"). */
export function csvTaka(paisa: number): string {
  const sign = paisa < 0 ? '-' : '';
  const abs = Math.abs(paisa);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

function csvCell(value: string | number | boolean): string {
  let text = String(value);
  // Block spreadsheet formula injection from names typed by users.
  if (/^[=+\-@\t\r]/.test(text) && typeof value === 'string' && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => string | number | boolean;
}

export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const lines = [columns.map((c) => csvCell(c.header)).join(',')];
  for (const row of rows) lines.push(columns.map((c) => csvCell(c.value(row))).join(','));
  // BOM so Excel opens UTF-8 (Bangla names) correctly.
  return `﻿${lines.join('\r\n')}\r\n`;
}

export function downloadCsv(filename: string, csv: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
