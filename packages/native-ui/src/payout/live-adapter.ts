import type { SupabaseClient } from '@supabase/supabase-js';
import { validateNid } from '@opurnota/shared-core';
import { randomId } from '../supabase';
import { MockPayoutAdapter, type KycRecord, type PayoutAccount, type PayoutRequest } from './adapter';

/**
 * Staging adapter for step 8. KYC goes to the server (kyc_submit / kyc_my_status, admin reviews it in
 * admin-web /kyc). Payout accounts, balances (wallet + open booking due) and payout requests use the
 * sandbox payout server (supabase/sandbox/migrations/20261217000000_listener_payout.sql); the server
 * checks KYC, due, limits and the 24-hour hold on new accounts again. The public profile stays on the
 * phone (demo) like the mock.
 *
 * Security rule: the full NID number and the document photos never leave this screen. Only the last
 * 4 digits are sent; the server has no photo storage yet (needs a private bucket, later step).
 */
export class StagingPayoutAdapter extends MockPayoutAdapter {
  readonly serverKyc = true;
  private submitted = new Map<string, KycRecord>();

  constructor(private readonly db: SupabaseClient) { super(); }

  override async getKyc(userId: string): Promise<KycRecord> {
    const { data, error } = await this.db.rpc('kyc_my_status');
    if (error) throw new Error(kycErrorText(error.message));
    const row = (Array.isArray(data) ? data[0] : data) as { status: string; submitted_at: string; review_reason: string | null } | undefined;
    const local = this.submitted.get(userId);
    const base: KycRecord = local ?? {
      status: 'not_submitted', fullName: '', nidNumber: '', dateOfBirth: '', nidFrontUri: null, nidBackUri: null, selfieUri: null,
      rejectReason: null, submittedAt: null,
    };
    if (!row) return base;
    const status = row.status === 'approved' ? 'verified' : row.status === 'pending' ? 'pending' : 'rejected';
    return { ...base, status, rejectReason: row.review_reason, submittedAt: Date.parse(row.submitted_at) };
  }

  override async submitKyc(userId: string, input: Omit<KycRecord, 'status' | 'rejectReason' | 'submittedAt'>): Promise<KycRecord> {
    if (input.fullName.trim().length < 3) throw new Error('NID অনুযায়ী পুরো নাম লিখুন।');
    if (!validateNid(input.nidNumber)) throw new Error('NID নম্বর ১০, ১৩ বা ১৭ সংখ্যার হতে হবে।');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dateOfBirth)) throw new Error('জন্ম তারিখ YYYY-MM-DD আকারে লিখুন।');
    if (!input.nidFrontUri || !input.nidBackUri || !input.selfieUri) throw new Error('NID-এর দুই পাশ ও সেলফি দিন।');
    const { error } = await this.db.rpc('kyc_submit', {
      p_legal_name: input.fullName.trim(), p_date_of_birth: input.dateOfBirth, p_doc_type: 'nid', p_doc_last4: input.nidNumber.slice(-4),
    });
    if (error) throw new Error(kycErrorText(error.message));
    // Keep only a masked number in memory; photos are not kept or sent.
    const record: KycRecord = {
      ...input, nidNumber: `••••${input.nidNumber.slice(-4)}`, nidFrontUri: null, nidBackUri: null, selfieUri: null,
      status: 'pending', rejectReason: null, submittedAt: Date.now(),
    };
    this.submitted.set(userId, record);
    return record;
  }

  override async listAccounts(): Promise<PayoutAccount[]> {
    const { data, error } = await this.db.rpc('payout_my_accounts');
    if (error) throw new Error(payoutErrorText(error.message));
    return ((data ?? []) as Array<Record<string, string | null>>).map((a) => ({
      id: a.id as string, method: a.method as PayoutAccount['method'], accountName: a.account_name as string,
      accountNumber: a.account_number as string, bankName: a.bank_name ?? undefined, branch: a.branch ?? undefined,
      routingNumber: a.routing_number ?? undefined,
    }));
  }

  override async saveAccount(_userId: string, account: Omit<PayoutAccount, 'id'>): Promise<PayoutAccount> {
    const { data, error } = await this.db.rpc('payout_add_account', {
      p_method: account.method, p_account_name: account.accountName.trim(), p_account_number: account.accountNumber.trim(),
      p_bank_name: account.bankName?.trim() ?? null, p_branch: account.branch?.trim() ?? null, p_routing_number: account.routingNumber?.trim() ?? null,
    });
    if (error) throw new Error(payoutErrorText(error.message));
    return { ...account, id: data as string };
  }

  override async removeAccount(_userId: string, id: string): Promise<void> {
    const { error } = await this.db.rpc('payout_remove_account', { p_account: id });
    if (error) throw new Error(payoutErrorText(error.message));
  }

  override async getBalances(): Promise<{ availablePaisa: number; duePaisa: number; kycRequired: boolean }> {
    const { data, error } = await this.db.rpc('payout_my_summary');
    if (error) throw new Error(payoutErrorText(error.message));
    const s = data as { balancePaisa: number; duePaisa: number; kycRequired: boolean };
    // The screen keeps the due back itself (checkPayout), so give it the wallet balance and the due separately.
    return { availablePaisa: Number(s.balancePaisa), duePaisa: Number(s.duePaisa), kycRequired: Boolean(s.kycRequired) };
  }

  override async listRequests(): Promise<PayoutRequest[]> {
    const { data, error } = await this.db.rpc('payout_my_requests', { p_offset: 0 });
    if (error) throw new Error(payoutErrorText(error.message));
    return ((data ?? []) as Array<{ id: string; account_id: string; paisa: number; status: PayoutRequest['status']; created_at: string; reason: string | null }>)
      .map((r) => ({ id: r.id, accountId: r.account_id, amountPaisa: Number(r.paisa), status: r.status, createdAt: Date.parse(r.created_at), note: r.reason }));
  }

  override async requestPayout(_userId: string, accountId: string, amountPaisa: number): Promise<PayoutRequest> {
    const id = randomId();
    const { error } = await this.db.rpc('payout_request', { p_id: id, p_account: accountId, p_paisa: amountPaisa });
    if (error) throw new Error(payoutErrorText(error.message));
    return { id, accountId, amountPaisa, status: 'pending', createdAt: Date.now(), note: null };
  }
}

export function payoutErrorText(message: string): string {
  if (message.includes('KYC required')) return 'KYC যাচাই শেষ না হলে টাকা তোলা যাবে না।';
  if (message.includes('New payout account on hold')) return 'নতুন অ্যাকাউন্টে ২৪ ঘণ্টা পর টাকা তোলা যাবে (নিরাপত্তার জন্য)।';
  if (message.includes('Insufficient payout balance')) return 'ব্যালেন্সে এত টাকা নেই (বকেয়া থাকলে তা বাদ যায়)।';
  if (message.includes('Payout amount out of range')) return 'পরিমাণ কমপক্ষে ৳১০০ এবং সর্বোচ্চ ৳৫০,০০০ হতে হবে।';
  if (message.includes('Too many open payout requests')) return 'আপনার ৩টি রিকোয়েস্ট এখনো অপেক্ষমাণ আছে। একসাথে সর্বোচ্চ ৩টি রাখা যায়। একটি পেমেন্ট হলে বা বাতিল হলে নতুন রিকোয়েস্ট দিন।';
  if (message.includes('Payout account locked')) return 'পেমেন্ট নম্বর পরিবর্তন করতে সাপোর্টে যোগাযোগ করুন।';
  if (message.includes('Invalid payout account')) return 'অ্যাকাউন্টের তথ্য সঠিক নয়। আবার দেখে নিন।';
  if (message.includes('Account has an open payout request')) return 'এই অ্যাকাউন্টে অপেক্ষমাণ রিকোয়েস্ট আছে।';
  if (message.includes('account_blocked')) return 'আপনার অ্যাকাউন্ট এখন বন্ধ আছে। সাপোর্টে যোগাযোগ করুন।';
  return 'কাজটি হয়নি। আবার চেষ্টা করুন।';
}

export function kycErrorText(message: string): string {
  if (message.includes('18 or older')) return 'শ্রোতা হতে বয়স কমপক্ষে ১৮ বছর হতে হবে।';
  if (message.includes('already submitted')) return 'আপনার যাচাইয়ের আবেদন আগেই জমা আছে।';
  if (message.includes('Listener account required')) return 'শুধু শ্রোতা অ্যাকাউন্ট যাচাই করতে পারে।';
  if (message.includes('Invalid KYC')) return 'তথ্য সঠিক নয়। আবার দেখে নিন।';
  return 'কাজটি হয়নি। আবার চেষ্টা করুন।';
}
