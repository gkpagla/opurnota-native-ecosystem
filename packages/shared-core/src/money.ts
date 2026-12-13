import { normalizeBanglaDigits } from './identity';
import type { CashRequestKind } from './types';

const bdtFormatter = new Intl.NumberFormat('bn-BD', {
  style: 'currency',
  currency: 'BDT',
});

export const CASH_LIMITS_PAISA = {
  depositMin: 1,
  depositMax: 100_000_000,
  withdrawalMin: 10_000, // ৳100
  withdrawalMax: 100_000_000, // ৳10,00,000
} as const;

/** Exact live parity BDT formatting from integer paisa. */
export function taka(paisa: number): string {
  return bdtFormatter.format(paisa / 100);
}

/** Exact live parity Taka string parser returning integer paisa or null. */
export function parseTaka(raw: string): number | null {
  const normalized = normalizeBanglaDigits(raw.trim());
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(normalized)) return null;
  const [whole = '0', fraction = ''] = normalized.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export function validateCashRequestPaisa(
  kind: CashRequestKind,
  paisa: number | null,
): { valid: true; paisa: number } | { valid: false; reason: string } {
  if (paisa === null || !Number.isInteger(paisa)) {
    return { valid: false, reason: 'টাকার পরিমাণ সঠিকভাবে লিখুন।' };
  }
  if (kind === 'withdrawal') {
    if (paisa < CASH_LIMITS_PAISA.withdrawalMin || paisa > CASH_LIMITS_PAISA.withdrawalMax) {
      return { valid: false, reason: 'উত্তোলন কমপক্ষে ৳১০০ এবং সর্বোচ্চ ৳১০,০০,০০০।' };
    }
    return { valid: true, paisa };
  }
  if (paisa < CASH_LIMITS_PAISA.depositMin || paisa > CASH_LIMITS_PAISA.depositMax) {
    return { valid: false, reason: 'টাকার পরিমাণ সঠিকভাবে লিখুন।' };
  }
  return { valid: true, paisa };
}
