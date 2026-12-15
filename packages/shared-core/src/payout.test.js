import test from 'node:test';
import assert from 'node:assert/strict';
import { PAYOUT_MIN_PAISA, checkPayout, validateBankAccount, validateMobileWallet, validateNid } from './payout.ts';

test('payout needs KYC, an account, the minimum and room after due', () => {
  const base = { kyc: 'verified', availablePaisa: 50_000, duePaisa: 0, amountPaisa: 20_000, hasAccount: true };
  assert.equal(checkPayout(base), null);
  // KYC is an admin switch (GK 2026-12-15: optional for now).
  assert.equal(checkPayout({ ...base, kyc: 'not_submitted' }), null);
  assert.match(checkPayout({ ...base, kyc: 'pending', kycRequired: true }), /KYC/);
  assert.match(checkPayout({ ...base, kyc: 'not_submitted', kycRequired: true }), /KYC/);
  assert.equal(checkPayout({ ...base, kycRequired: true }), null);
  assert.notEqual(checkPayout({ ...base, hasAccount: false }), null);
  assert.notEqual(checkPayout({ ...base, amountPaisa: PAYOUT_MIN_PAISA - 1 }), null);
  assert.equal(checkPayout({ ...base, amountPaisa: PAYOUT_MIN_PAISA }), null);
  assert.equal(checkPayout({ ...base, duePaisa: 30_000, amountPaisa: 20_000 }), null);
  assert.notEqual(checkPayout({ ...base, duePaisa: 30_001, amountPaisa: 20_000 }), null);
  assert.notEqual(checkPayout({ ...base, amountPaisa: null }), null);
});

test('NID, mobile wallet and bank account validation', () => {
  assert.equal(validateNid('1234567890'), true);
  assert.equal(validateNid('1234567890123'), true);
  assert.equal(validateNid('12345678901234567'), true);
  assert.equal(validateNid('12345'), false);
  assert.equal(validateMobileWallet('01712345678'), true);
  assert.equal(validateMobileWallet('01212345678'), false);
  const bank = { accountName: 'Rahim Uddin', accountNumber: '1234567890', bankName: 'Dutch-Bangla Bank', branch: 'Motijheel', routingNumber: '090271234' };
  assert.equal(validateBankAccount(bank), null);
  assert.notEqual(validateBankAccount({ ...bank, routingNumber: '123' }), null);
  assert.notEqual(validateBankAccount({ ...bank, accountNumber: '12a' }), null);
});
