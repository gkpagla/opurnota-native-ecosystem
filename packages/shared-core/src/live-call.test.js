import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAILY_FREE_SECONDS, previewSettlement, canStartCall, maxCallSeconds, estimateChargePaisa, isLowBalance, dhakaDate, connectedSeconds,
} from './live-call.ts';

// Fixture rates from tests/current-live-parity/rates.json (configuration, not proof of live values).
const audio = { customerPaisa: 500, listenerPaisa: 250 };
const rich = 10_000_000;

test('started-minute guest charge and per-second listener earning match cash_close', () => {
  const cases = [
    [0, 0, 0], [1, 500, 4], [59, 500, 246], [60, 500, 250], [61, 1000, 254],
    [119, 1000, 496], [120, 1000, 500], [121, 1500, 504],
  ];
  for (const [elapsed, charge, earning] of cases) {
    const s = previewSettlement({ elapsedSeconds: elapsed, freeSeconds: 0, balancePaisa: rich, ...audio });
    assert.equal(s.chargePaisa, charge, `charge at ${elapsed}s`);
    assert.equal(s.earningPaisa, earning, `earning at ${elapsed}s`);
    assert.equal(s.platformPaisa, charge - earning);
  }
});

test('free seconds are not charged but the listener still earns for them', () => {
  const s = previewSettlement({ elapsedSeconds: 90, freeSeconds: 60, balancePaisa: rich, ...audio });
  assert.equal(s.freeUsedSeconds, 60);
  assert.equal(s.paidSeconds, 30);
  assert.equal(s.chargePaisa, 500);
  assert.equal(s.earningPaisa, 375);
});

test('paid time is capped by whole minutes the balance covers', () => {
  const s = previewSettlement({ elapsedSeconds: 200, freeSeconds: 0, balancePaisa: 1200, ...audio });
  assert.equal(s.paidSeconds, 120);
  assert.equal(s.chargePaisa, 1000);
});

test('start, stop time, estimate and warning helpers', () => {
  assert.equal(canStartCall(0, 499, 500), false);
  assert.equal(canStartCall(0, 500, 500), true);
  assert.equal(canStartCall(60, 0, 500), true);
  assert.equal(maxCallSeconds(60, 1200, 500), 180);
  assert.equal(estimateChargePaisa(10 * 60, 60, 500), 4500);
  assert.equal(isLowBalance(61_000, 0), false);
  assert.equal(isLowBalance(60_000, 0), true);
  assert.equal(isLowBalance(null, 0), false);
});

test('Dhaka day boundary and connected seconds', () => {
  assert.equal(dhakaDate(Date.parse('2026-12-13T17:59:59Z')), '2026-12-13');
  assert.equal(dhakaDate(Date.parse('2026-12-13T18:00:00Z')), '2026-12-14');
  assert.equal(connectedSeconds({ media_at: '2026-12-13T10:00:00.000500Z', stop_at: null, closed_at: '2026-12-13T10:01:00.000400Z' }), 59);
  assert.equal(connectedSeconds({ media_at: '2026-12-13T10:00:00Z', stop_at: '2026-12-13T10:00:30Z', closed_at: '2026-12-13T10:01:00Z' }), 30);
  assert.equal(connectedSeconds({ media_at: null, stop_at: null, closed_at: '2026-12-13T10:01:00Z' }), null);
});

test('daily free allowance is ten minutes', () => {
  assert.equal(DAILY_FREE_SECONDS, 600);
  assert.equal(estimateChargePaisa(600, DAILY_FREE_SECONDS, 500), 0);
  assert.equal(estimateChargePaisa(601, DAILY_FREE_SECONDS, 500), 500);
});
