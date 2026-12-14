import type { SupabaseClient } from '@supabase/supabase-js';
import { validateNid } from '@opurnota/shared-core';
import { MockPayoutAdapter, type KycRecord } from './adapter';

/**
 * Staging adapter for step 8. KYC goes to the server (kyc_submit / kyc_my_status, admin reviews it in
 * admin-web /kyc). The due comes from the booking adapter (booking_my_due on staging). Payout accounts,
 * payout requests and the public profile have no server functions yet, so they stay on the phone
 * (demo) like the mock.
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
}

export function kycErrorText(message: string): string {
  if (message.includes('18 or older')) return 'শ্রোতা হতে বয়স কমপক্ষে ১৮ বছর হতে হবে।';
  if (message.includes('already submitted')) return 'আপনার যাচাইয়ের আবেদন আগেই জমা আছে।';
  if (message.includes('Listener account required')) return 'শুধু শ্রোতা অ্যাকাউন্ট যাচাই করতে পারে।';
  if (message.includes('Invalid KYC')) return 'তথ্য সঠিক নয়। আবার দেখে নিন।';
  return 'কাজটি হয়নি। আবার চেষ্টা করুন।';
}
