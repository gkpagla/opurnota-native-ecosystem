import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REPORT_CATEGORIES, SAFETY_RULES, canRateSession, validateRating, validateReport, liveReportReason,
  isBlockedPair, withoutBlocked, ratingSummary, flaggedSignals,
} from './safety.ts';

const D = 86_400_000;
const now = Date.parse('2026-12-14T03:00:00Z');
const session = (o = {}) => ({ sessionKind: 'instant', sessionId: 's', listenerId: 'L', endedAt: now - D, connectedSeconds: 120, alreadyRated: false, ...o });

test('report categories match V3 growth.report_details', () => {
  assert.deepEqual([...REPORT_CATEGORIES], ['sexual_content', 'harassment', 'blackmail', 'fraud', 'unauthorized_recording', 'illegal_activity', 'other']);
});

test('rating: Guest only, connected, once, within 7 days, not blocked', () => {
  const ctx = { role: 'a', now, blocked: false };
  assert.equal(canRateSession(session(), ctx).ok, true);
  assert.equal(canRateSession(session(), { ...ctx, role: 'b' }).ok, false);
  assert.equal(canRateSession(session({ connectedSeconds: 0 }), ctx).ok, false);
  assert.equal(canRateSession(session({ alreadyRated: true }), ctx).ok, false);
  assert.equal(canRateSession(session({ endedAt: now - SAFETY_RULES.ratingWindowMs }), ctx).ok, false);
  assert.equal(canRateSession(session(), { ...ctx, blocked: true }).ok, false);
  assert.equal(validateRating({ stars: 5 }).ok, true);
  for (const stars of [0, 6, 2.5, NaN]) assert.equal(validateRating({ stars }).ok, false);
  assert.equal(validateRating({ stars: 3, comment: 'x'.repeat(501) }).ok, false);
});

test('report: roles, category, other needs details, 24h cooldown', () => {
  const base = { reporterId: 'G', reporterRole: 'a', reportedId: 'L', reportedRole: 'b', category: 'fraud' };
  assert.equal(validateReport(base, now).ok, true);
  assert.equal(validateReport({ ...base, reporterRole: 'b', reportedRole: 'a' }, now).ok, true);
  assert.equal(validateReport({ ...base, reportedRole: 'a' }, now).ok, false);
  assert.equal(validateReport({ ...base, reportedRole: 'admin' }, now).ok, false);
  assert.equal(validateReport({ ...base, reportedId: 'G' }, now).ok, false);
  assert.equal(validateReport({ ...base, category: 'spam' }, now).ok, false);
  assert.equal(validateReport({ ...base, category: 'other', details: '  ' }, now).ok, false);
  assert.equal(validateReport({ ...base, category: 'other', details: 'asked for bKash' }, now).ok, true);
  assert.equal(validateReport({ ...base, lastReportAt: now - D + 1 }, now).ok, false);
  assert.equal(validateReport({ ...base, lastReportAt: now - D }, now).ok, true);
  assert.equal(liveReportReason('harassment', ' bad words '), 'harassment: bad words');
  assert.equal(liveReportReason('fraud'), 'fraud');
});

test('block works in both directions and filters lists', () => {
  const blocks = [{ blockerId: 'L1', blockedId: 'G' }];
  assert.equal(isBlockedPair(blocks, 'G', 'L1'), true);
  assert.equal(isBlockedPair(blocks, 'L1', 'G'), true);
  assert.equal(isBlockedPair(blocks, 'G', 'L2'), false);
  const listeners = [{ id: 'L1' }, { id: 'L2' }];
  assert.deepEqual(withoutBlocked(listeners, 'G', blocks, (l) => l.id), [{ id: 'L2' }]);
});

test('rating summary hidden below 3 visible ratings', () => {
  assert.deepEqual(ratingSummary([{ stars: 5 }, { stars: 4 }]), { average: null, total: 2 });
  assert.deepEqual(ratingSummary([{ stars: 1 }, { stars: 2 }, { stars: 2 }]), { average: 1.7, total: 3 });
  assert.deepEqual(ratingSummary([{ stars: 1 }, { stars: 5 }, { stars: 5 }, { stars: 1, hidden: true }]), { average: 3.7, total: 3 });
});

test('admin review flags repeated signals inside the window; voided events do not count', () => {
  const ev = (signal, daysAgo, o = {}) => ({ signal, at: now - daysAgo * D, ...o });
  assert.deepEqual(flaggedSignals([ev('reports', 1, { from: 'a' }), ev('reports', 2, { from: 'a' }), ev('reports', 3, { from: 'b' })], now), []);
  assert.deepEqual(flaggedSignals([ev('reports', 1, { from: 'a' }), ev('reports', 2, { from: 'b' }), ev('reports', 3, { from: 'c' })], now), ['reports']);
  assert.deepEqual(flaggedSignals([ev('listener_no_show', 1), ev('listener_no_show', 40)], now), []);
  assert.deepEqual(flaggedSignals([ev('listener_no_show', 1), ev('listener_no_show', 5)], now), ['listener_no_show']);
  assert.deepEqual(flaggedSignals([ev('listener_no_show', 1), ev('listener_no_show', 5, { voided: true })], now), []);
  assert.deepEqual(flaggedSignals([ev('listener_late', 1), ev('listener_late', 2)], now, [{ signal: 'listener_late', minCount: 2, windowDays: 7 }]), ['listener_late']);
});
