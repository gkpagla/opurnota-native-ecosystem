/**
 * Step 8 pure payout rules (display and client checks; the server stays the authority).
 * Platform rules: KYC before payout when the admin switch is ON (optional for now); taka/paisa only; due is kept back before payout.
 * No imports so Node tests can load this file directly.
 */
export type KycStatus = 'not_submitted' | 'pending' | 'verified' | 'rejected';
/** Step 8 payout account methods (the live withdrawal request keeps its own PayoutMethod). */
export type PayoutAccountMethod = 'bkash' | 'nagad' | 'bank';

export const PAYOUT_MIN_PAISA = 10_000; // ৳100, same minimum as the live withdrawal

export function validateNid(nid: string) {
  return /^(\d{10}|\d{13}|\d{17})$/.test(nid.trim());
}

export function validateMobileWallet(number: string) {
  return /^01[3-9]\d{8}$/.test(number.trim());
}

export function validateBankAccount(a: { accountName: string; accountNumber: string; bankName?: string; branch?: string; routingNumber?: string }) {
  if (a.accountName.trim().length < 3) return 'অ্যাকাউন্টের নাম লিখুন।';
  if (!/^\d{8,20}$/.test(a.accountNumber.trim())) return 'অ্যাকাউন্ট নম্বর ৮ থেকে ২০ সংখ্যার হতে হবে।';
  if (!a.bankName?.trim()) return 'ব্যাংকের নাম লিখুন।';
  if (!a.branch?.trim()) return 'শাখার নাম লিখুন।';
  if (!/^\d{9}$/.test(a.routingNumber?.trim() ?? '')) return 'রাউটিং নম্বর ৯ সংখ্যার হতে হবে।';
  return null;
}

/**
 * What a payout request needs: account, amount within available minus due, and KYC verified when the
 * admin switch requires it (payout.settings.kyc_required; GK 2026-12-15: optional for now, so default false).
 */
export function checkPayout(input: { kyc: KycStatus; availablePaisa: number; duePaisa: number; amountPaisa: number | null; hasAccount: boolean; kycRequired?: boolean }) {
  if ((input.kycRequired ?? false) && input.kyc !== 'verified') return 'KYC যাচাই শেষ না হলে টাকা তোলা যাবে না।';
  if (!input.hasAccount) return 'আগে একটি পেমেন্ট অ্যাকাউন্ট যোগ করুন।';
  if (input.amountPaisa === null || !Number.isInteger(input.amountPaisa)) return 'টাকার পরিমাণ সঠিকভাবে লিখুন।';
  if (input.amountPaisa < PAYOUT_MIN_PAISA) return 'কমপক্ষে ৳১০০ তুলতে হবে।';
  const usable = Math.max(0, input.availablePaisa - input.duePaisa);
  if (input.amountPaisa > usable) return 'বকেয়া বাদ দিয়ে এত টাকা তোলা যাবে না।';
  return null;
}

