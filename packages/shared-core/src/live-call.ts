/**
 * Pure mirrors of the live call money rules, for DISPLAY ONLY (estimates, receipts, warnings).
 * The server (support_private.cash_close, cash_confirm_call, cash_start_call) is authoritative and
 * always decides the real charge and earning. Do not use these to move money.
 * All amounts are integer paisa (100 paisa = ৳1). This file has no imports so Node tests can load it directly.
 */

/** Daily free allowance per guest (Asia/Dhaka day). Partial use marks the whole day used. */
export const DAILY_FREE_SECONDS = 600;

/** Client timings used by the live web call panel. */
export const LIVE_CALL_TIMINGS = Object.freeze({
  setupTimeoutMs: 35_000,
  heartbeatEveryMs: 2_500,
  lostMediaEndMs: 8_000,
  meterTickMs: 800,
  callerDispatchPollMs: 1_500,
  callSignalPollMs: 1_800,
  listenerOfferPollMs: 2_500,
  listenerPresencePingMs: 25_000,
});

export interface SettlementInput {
  /** Seconds between media start and min(end, server stop time). */
  readonly elapsedSeconds: number;
  /** Free seconds granted to this call (cash_dispatches.free_seconds). */
  readonly freeSeconds: number;
  /** Guest wallet balance at settlement. */
  readonly balancePaisa: number;
  /** Per-minute guest rate frozen on the dispatch. */
  readonly customerPaisa: number;
  /** Per-minute listener rate frozen on the dispatch. */
  readonly listenerPaisa: number;
}

export interface Settlement {
  readonly freeUsedSeconds: number;
  readonly paidSeconds: number;
  readonly chargePaisa: number;
  readonly earningPaisa: number;
  readonly platformPaisa: number;
}

function int(value: number, name: string) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Invalid ${name}`);
  return value;
}

/** Same arithmetic as support_private.cash_close for a call whose media started. */
export function previewSettlement(input: SettlementInput): Settlement {
  const elapsed = int(input.elapsedSeconds, 'elapsedSeconds');
  const free = int(input.freeSeconds, 'freeSeconds');
  const balance = int(input.balancePaisa, 'balancePaisa');
  const rate = int(input.customerPaisa, 'customerPaisa');
  const listenerRate = int(input.listenerPaisa, 'listenerPaisa');
  if (rate === 0) throw new Error('Invalid customerPaisa');
  const freeUsed = Math.min(elapsed, free);
  const affordable = Math.floor(balance / rate) * 60;
  const paid = Math.min(elapsed - freeUsed, affordable);
  // Guest: every started paid minute. Listener: every connected second (free + paid), rounded once.
  const charge = Math.floor((paid + 59) / 60) * rate;
  const earning = Math.floor(((freeUsed + paid) * listenerRate + 30) / 60);
  return { freeUsedSeconds: freeUsed, paidSeconds: paid, chargePaisa: charge, earningPaisa: earning, platformPaisa: charge - earning };
}

/** cash_start_call refuses when today's free time is used up and the balance is below one minute. */
export function canStartCall(freeLeftSeconds: number, balancePaisa: number, customerPaisa: number): boolean {
  return !(freeLeftSeconds <= 0 && balancePaisa < customerPaisa);
}

/** Longest possible call (seconds), as cash_confirm_call sets stop_at. */
export function maxCallSeconds(freeLeftSeconds: number, balancePaisa: number, customerPaisa: number): number {
  if (customerPaisa <= 0) return Math.max(0, freeLeftSeconds);
  return Math.max(0, freeLeftSeconds) + Math.floor(Math.max(0, balancePaisa) / customerPaisa) * 60;
}

/** Estimated guest charge for a planned length, shown before the call. */
export function estimateChargePaisa(plannedSeconds: number, freeLeftSeconds: number, customerPaisa: number): number {
  const paid = Math.max(0, plannedSeconds - Math.max(0, freeLeftSeconds));
  return Math.floor((paid + 59) / 60) * customerPaisa;
}

/** Low-balance warning during a call: true when the server stop time is within `withinSeconds`. */
export function isLowBalance(stopAtMs: number | null, nowMs: number, withinSeconds = 60): boolean {
  return stopAtMs !== null && stopAtMs - nowMs <= withinSeconds * 1000;
}

/** Bangladesh calendar date (YYYY-MM-DD), the day used for the free allowance. UTC+6, no DST. */
export function dhakaDate(nowMs: number = Date.now()): string {
  return new Date(nowMs + 6 * 3_600_000).toISOString().slice(0, 10);
}

function micros(value: string) {
  const fraction = value.match(/\.(\d+)/)?.[1] ?? '';
  return Date.parse(value) * 1000 + Number(fraction.padEnd(6, '0').slice(3, 6));
}

/** Connected seconds of a closed dispatch: floor(least(closed_at, stop_at) - media_at), like the server. */
export function connectedSeconds(row: { media_at: string | null; stop_at: string | null; closed_at: string | null }): number | null {
  if (!row.media_at || !row.closed_at) return null;
  const closed = micros(row.closed_at);
  const end = row.stop_at ? Math.min(micros(row.stop_at), closed) : closed;
  const seconds = Math.floor((end - micros(row.media_at)) / 1_000_000);
  return Number.isFinite(seconds) ? Math.max(0, seconds) : null;
}
