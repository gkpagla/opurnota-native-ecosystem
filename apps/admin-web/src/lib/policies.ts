'use client';

import { getSupabase, isMissingFunction } from './supabase';

/**
 * Admin client for Terms / Privacy / Refund text (supabase/sandbox/v3/008_policy_admin.sql).
 * Every save makes a new numbered draft; publishing a draft makes it live and asks users to agree again.
 * Demo drafts (is_demo) can never be published. Every write needs a reason and goes to the audit log.
 */

export const POLICY_DOCS = [
  { doc: 'terms', label: 'Terms', path: '/terms' },
  { doc: 'privacy', label: 'Privacy policy', path: '/privacy' },
  { doc: 'refund', label: 'Refund policy', path: '/refund' },
  { doc: 'community', label: 'Community policy', path: '/safety' },
] as const;

export type PolicyDoc = (typeof POLICY_DOCS)[number]['doc'];
export type Audience = 'a' | 'b';

export interface PolicyVersionRow {
  doc: string;
  version: number;
  title_bn: string;
  audience: Audience[];
  is_demo: boolean;
  body_chars: number;
  published_at: string | null;
  created_at: string;
  created_by: string | null;
  is_live: boolean;
}

export interface PolicyVersion {
  doc: string;
  version: number;
  title_bn: string;
  body_bn: string;
  audience: Audience[];
  is_demo: boolean;
  published_at: string | null;
}

export type Loaded<T> = { state: 'ok'; data: T } | { state: 'missing' } | { state: 'error'; message: string };

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<Loaded<T>> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (isMissingFunction(error)) return { state: 'missing' };
  if (error) return { state: 'error', message: error.message };
  return { state: 'ok', data: data as T };
}

export const loadPolicies = () => call<PolicyVersionRow[]>('v3_admin_policies');

export async function loadPolicyVersion(doc: string, version: number): Promise<Loaded<PolicyVersion | null>> {
  const result = await call<PolicyVersion[]>('v3_admin_policy_version', { p_doc: doc, p_version: version });
  return result.state === 'ok' ? { state: 'ok', data: result.data[0] ?? null } : result;
}

export const saveDraft = (doc: string, title: string, body: string, audience: Audience[], reason: string) =>
  call<number>('v3_admin_save_policy', { p_doc: doc, p_title_bn: title, p_body_bn: body, p_audience: audience, p_reason: reason });

export const publishVersion = (doc: string, version: number, reason: string) =>
  call<null>('v3_admin_publish_policy', { p_doc: doc, p_version: version, p_reason: reason });

/** Server error codes shown in Banglish. */
export function policyError(message: string): string {
  if (message.includes('demo_cannot_publish')) return 'Demo text cannot be published. Paste the lawyer text, save a new draft, then publish it.';
  if (message.includes('not_a_draft')) return 'This version is already published.';
  if (message.includes('Permission')) return 'You do not have permission for this action (settings.manage needed).';
  if (message.includes('reason_required')) return 'Enter a reason (at least 5 characters).';
  if (message.includes('policy_body_size') || message.includes('check constraint')) return 'Title cannot be empty and text cannot exceed 100,000 characters.';
  return 'Not saved. Please try again.';
}
