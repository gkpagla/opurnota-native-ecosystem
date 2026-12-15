import { checkPayout, validateBankAccount, validateMobileWallet, validateNid, type KycStatus, type PayoutAccountMethod as PayoutMethod } from '@opurnota/shared-core';
import { getBookingAdapter } from '../booking/adapter';

export { PAYOUT_MIN_PAISA, checkPayout } from '@opurnota/shared-core';
export type { KycStatus } from '@opurnota/shared-core';
export type { PayoutAccountMethod as PayoutMethod } from '@opurnota/shared-core';

/**
 * Step 8 data access: KYC, payout accounts, payout requests, due, listener public profile.
 * Only the mock exists until staging Supabase is ready. The live withdrawal request in the
 * Wallet tab is unchanged; these screens show only in sandbox builds.
 * Rules (platform rules): no payout without KYC; amounts in taka/paisa; due is recovered
 * from future earnings before payout.
 */


export interface KycRecord {
  status: KycStatus;
  fullName: string;
  /**
   * Live adapter rule (security review): never cache the full NID or the NID/selfie images on the
   * phone (no AsyncStorage/files). Upload straight to private storage, then keep only a masked
   * number (last 4 digits) in memory for display.
   */
  nidNumber: string;
  dateOfBirth: string;
  nidFrontUri: string | null;
  nidBackUri: string | null;
  selfieUri: string | null;
  rejectReason: string | null;
  submittedAt: number | null;
}

export interface PayoutAccount {
  id: string;
  method: PayoutMethod;
  accountName: string;
  accountNumber: string;
  bankName?: string;
  branch?: string;
  routingNumber?: string;
}

export interface PayoutRequest {
  id: string;
  accountId: string;
  amountPaisa: number;
  status: 'pending' | 'approved' | 'paid' | 'rejected' | 'cancelled';
  createdAt: number;
  note: string | null;
}

export interface ListenerPublicProfile {
  photoUri: string | null;
  bio: string;
  hobbies: string[];
  status: 'draft' | 'pending_review' | 'approved';
}

export interface PayoutAdapter {
  readonly kind: 'mock' | 'live';
  getKyc(userId: string): Promise<KycRecord>;
  submitKyc(userId: string, input: Omit<KycRecord, 'status' | 'rejectReason' | 'submittedAt'>): Promise<KycRecord>;
  listAccounts(userId: string): Promise<PayoutAccount[]>;
  saveAccount(userId: string, account: Omit<PayoutAccount, 'id'>): Promise<PayoutAccount>;
  removeAccount(userId: string, id: string): Promise<void>;
  getBalances(userId: string): Promise<{ availablePaisa: number; duePaisa: number; kycRequired?: boolean }>;
  listRequests(userId: string): Promise<PayoutRequest[]>;
  requestPayout(userId: string, accountId: string, amountPaisa: number): Promise<PayoutRequest>;
  getProfile(userId: string): Promise<ListenerPublicProfile>;
  saveProfile(userId: string, profile: Omit<ListenerPublicProfile, 'status'>): Promise<ListenerPublicProfile>;
}

const emptyKyc: KycRecord = {
  status: 'not_submitted', fullName: '', nidNumber: '', dateOfBirth: '', nidFrontUri: null, nidBackUri: null, selfieUri: null, rejectReason: null, submittedAt: null,
};

/** In-memory demo. KYC auto-verifies after a short wait so the payout flow can be tried. */
export class MockPayoutAdapter implements PayoutAdapter {
  readonly kind = 'mock' as const;
  private kyc = new Map<string, KycRecord>();
  private accounts = new Map<string, PayoutAccount[]>();
  private requests = new Map<string, PayoutRequest[]>();
  private profiles = new Map<string, ListenerPublicProfile>();
  private seq = 0;
  constructor(private readonly now: () => number = Date.now, private readonly verifyAfterMs = 10_000) {}

  async getKyc(userId: string) {
    const k = this.kyc.get(userId) ?? emptyKyc;
    if (k.status === 'pending' && k.submittedAt !== null && this.now() - k.submittedAt >= this.verifyAfterMs) {
      const verified = { ...k, status: 'verified' as const };
      this.kyc.set(userId, verified);
      return verified;
    }
    return k;
  }

  async submitKyc(userId: string, input: Omit<KycRecord, 'status' | 'rejectReason' | 'submittedAt'>) {
    if (input.fullName.trim().length < 3) throw new Error('NID অনুযায়ী পুরো নাম লিখুন।');
    if (!validateNid(input.nidNumber)) throw new Error('NID নম্বর ১০, ১৩ বা ১৭ সংখ্যার হতে হবে।');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dateOfBirth)) throw new Error('জন্ম তারিখ YYYY-MM-DD আকারে লিখুন।');
    const age = (this.now() - Date.parse(input.dateOfBirth)) / (365.25 * 86_400_000);
    if (!(age >= 18)) throw new Error('শ্রোতা হতে বয়স কমপক্ষে ১৮ বছর হতে হবে।');
    if (!input.nidFrontUri || !input.nidBackUri || !input.selfieUri) throw new Error('NID-এর দুই পাশ ও সেলফি দিন।');
    const record: KycRecord = { ...input, status: 'pending', rejectReason: null, submittedAt: this.now() };
    this.kyc.set(userId, record);
    return record;
  }

  async listAccounts(userId: string) { return this.accounts.get(userId) ?? []; }

  async saveAccount(userId: string, account: Omit<PayoutAccount, 'id'>) {
    if (account.method === 'bank') {
      const e = validateBankAccount(account);
      if (e) throw new Error(e);
    } else {
      if (!validateMobileWallet(account.accountNumber)) throw new Error('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।');
      if (account.accountName.trim().length < 3) throw new Error('অ্যাকাউন্টের নাম লিখুন।');
    }
    const saved = { ...account, id: `acc-${++this.seq}` };
    this.accounts.set(userId, [...(this.accounts.get(userId) ?? []), saved]);
    return saved;
  }

  async removeAccount(userId: string, id: string) {
    if ((this.requests.get(userId) ?? []).some((r) => r.accountId === id && r.status === 'pending')) throw new Error('এই অ্যাকাউন্টে অপেক্ষমাণ রিকোয়েস্ট আছে।');
    this.accounts.set(userId, (this.accounts.get(userId) ?? []).filter((a) => a.id !== id));
  }

  async getBalances(userId: string): Promise<{ availablePaisa: number; duePaisa: number; kycRequired?: boolean }> {
    const booking = getBookingAdapter();
    const duePaisa = booking.myDue ? (await booking.myDue()).duePaisa : (await booking.adminOverview()).dues[userId] ?? 0;
    const pending = (this.requests.get(userId) ?? []).filter((r) => r.status === 'pending').reduce((s, r) => s + r.amountPaisa, 0);
    return { availablePaisa: Math.max(0, 50_000 - pending), duePaisa };
  }

  async listRequests(userId: string) { return [...(this.requests.get(userId) ?? [])].reverse(); }

  async requestPayout(userId: string, accountId: string, amountPaisa: number) {
    const [kyc, accounts, balances] = await Promise.all([this.getKyc(userId), this.listAccounts(userId), this.getBalances(userId)]);
    const err = checkPayout({ kyc: kyc.status, availablePaisa: balances.availablePaisa, duePaisa: balances.duePaisa, amountPaisa, hasAccount: accounts.some((a) => a.id === accountId), kycRequired: balances.kycRequired });
    if (err) throw new Error(err);
    const req: PayoutRequest = { id: `payout-${++this.seq}`, accountId, amountPaisa, status: 'pending', createdAt: this.now(), note: null };
    this.requests.set(userId, [...(this.requests.get(userId) ?? []), req]);
    return req;
  }

  async getProfile(userId: string) { return this.profiles.get(userId) ?? { photoUri: null, bio: '', hobbies: [], status: 'draft' as const }; }

  async saveProfile(userId: string, p: Omit<ListenerPublicProfile, 'status'>) {
    if (p.bio.trim().length > 300) throw new Error('পরিচিতি সর্বোচ্চ ৩০০ অক্ষর।');
    if (p.hobbies.length > 8) throw new Error('সর্বোচ্চ ৮টি শখ দিন।');
    if (/(https?:\/\/|www\.|\b01[3-9]\d{8}\b|@)/i.test(p.bio)) throw new Error('পরিচিতিতে ফোন নম্বর, লিংক বা ইমেইল দেওয়া যাবে না।');
    const saved: ListenerPublicProfile = { ...p, bio: p.bio.trim(), status: 'pending_review' };
    this.profiles.set(userId, saved);
    return saved;
  }
}

let shared: PayoutAdapter | null = null;
export function getPayoutAdapter(): PayoutAdapter {
  shared ??= new MockPayoutAdapter();
  return shared;
}

/** Switch adapter, e.g. the staging adapter (KYC on the server) in sandbox builds. */
export function setPayoutAdapter(adapter: PayoutAdapter) {
  shared = adapter;
}
