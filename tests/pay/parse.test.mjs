import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSms, canon } from '../../supabase/functions/pay-ingest/parse.ts';
// All numbers below are made up.
const bk = (amt, bal, id, at) => `You have received Tk ${amt} from 01700000000. Fee Tk 0.00. Balance Tk ${bal}. TrxID ${id} at ${at}`;
test('bKash payment with thousands comma and Dhaka time', () => {
  const r = parseSms('bKash', bk('3,000.00', '6,783.49', 'DLV9L8MQ2Z', '31/12/2026 13:22'));
  assert.equal(r.kind, 'payment'); assert.equal(r.paisa, 300000); assert.equal(r.balance, 678349);
  assert.equal(r.trx, canon('DLV9L8MQ2Z')); assert.equal(new Date(r.timeMs).toISOString(), '2026-12-31T07:22:00.000Z');
});
test('O and 0 mix-up still matches', () => { assert.equal(canon('dlv4l8osvw'), canon('DLV4L80SVW')); });
test('bKash sent/cash-out is balance only, never a payment', () => {
  const r = parseSms('bKash', 'Cash Out Tk 500.00 to 01700000000 successful. Fee Tk 9.25. Balance Tk 1,000.00. TrxID ABCDEF12 at 31/12/2026 14:00');
  assert.equal(r.kind, 'balance'); assert.equal(r.balance, 100000);
});
const rk = (amt, fee, bal, id, d) => `Tk${amt} received from A/C:***240 Fee:${fee}, Your A/C Balance: Tk${bal} TxnId:${id} Date:${d}. Download https://bit.ly/nexuspay`;
test('Rocket pm time and both fee spellings', () => {
  for (const fee of ['Tk0', 'Tk.00']) {
    const r = parseSms('16216', rk('100.00', fee, '107.40', '7316200198', '30-DEC-26 07:04:15 pm'));
    assert.equal(r.kind, 'payment'); assert.equal(r.paisa, 10000); assert.equal(r.balance, 10740); assert.equal(r.trx, '7316200198');
    assert.equal(new Date(r.timeMs).toISOString(), '2026-12-30T13:04:15.000Z');
  }
});
test('Rocket 12 am / 12 pm', () => {
  assert.equal(new Date(parseSms('16216', rk('10.00', 'Tk0', '1.00', '7316200199', '01-JAN-27 12:05:00 am')).timeMs).toISOString(), '2026-12-31T18:05:00.000Z');
  assert.equal(new Date(parseSms('16216', rk('10.00', 'Tk0', '1.00', '7316200199', '01-JAN-27 12:05:00 pm')).timeMs).toISOString(), '2027-01-01T06:05:00.000Z');
});
test('Rocket interest credit is never a payment', () => {
  const r = parseSms('16216', 'Dear Sir, your A/C ***613 credited (Interest Credit) Tk12.00. Balance: Tk119.40');
  assert.equal(r.kind, 'balance'); assert.equal(r.paisa, undefined);
});
test('other senders are ignored', () => { assert.equal(parseSms('MyBank', bk('1.00', '2.00', 'AAAAAA11', '31/12/2026 13:22')), null); });

test('Nagad payment (multi-line sample, late SMS keeps its own time)', () => {
  const r = parseSms('NAGAD', 'Money Received.\nAmount: Tk 50.00\nSender: 01700000000\nRef: N/A\nTxnID: 76KP5090\nBalance: Tk 188.22\n31/12/2026 19:29');
  assert.equal(r.kind, 'payment'); assert.equal(r.paisa, 5000); assert.equal(r.balance, 18822); assert.equal(r.trx, '76KP5090');
  assert.equal(new Date(r.timeMs).toISOString(), '2026-12-31T13:29:00.000Z');
});
test('Nagad cash-out is balance only', () => {
  assert.equal(parseSms('NAGAD', 'Cash Out Successful. Amount: Tk 100.00 Balance: Tk 88.22 31/12/2026 19:40').kind, 'balance');
});

// Reference text is typed by the sender: it must never be able to change amount, ID, balance or time.
const FAKE = 'Ref: TxnID: FAKE0000 Balance: Tk 1.00 01/01/2020 00:00 Fee Tk 0.00. Balance Tk 9,999.00. TrxID FAKE1111 at 01/01/2020 00:00';
test('Nagad: injected Ref cannot change the fields', () => {
  const r = parseSms('NAGAD', 'Money Received. Amount: Tk 50.00 Sender: 01700000000 ' + FAKE.split('Ref:')[0] + 'Ref: TxnID: FAKE0000 Balance: Tk 1.00 01/01/2020 00:00 TxnID: 76KP5090 Balance: Tk 188.22 31/12/2026 19:29');
  assert.equal(r.paisa, 5000); assert.equal(r.trx, '76KP5090'); assert.equal(r.balance, 18822); assert.equal(new Date(r.timeMs).toISOString(), '2026-12-31T13:29:00.000Z');
});
test('bKash: injected Ref cannot change the fields (and a Ref is accepted)', () => {
  const r = parseSms('bKash', 'You have received Tk 200.00 from 01700000000. Ref ' + FAKE + '. Fee Tk 0.00. Balance Tk 3,783.49. TrxID DLV1L50XLV at 31/12/2026 12:17');
  assert.equal(r.paisa, 20000); assert.equal(r.trx, canon('DLV1L50XLV')); assert.equal(r.balance, 378349); assert.equal(new Date(r.timeMs).toISOString(), '2026-12-31T06:17:00.000Z');
});
test('Rocket: injected text before the real tail cannot change the fields', () => {
  const r = parseSms('16216', 'Tk100.00 received from A/C:***240 Note TxnId:9999999999 Date:01-JAN-20 01:00:00 am Fee:Tk0, Your A/C Balance: Tk107.40 TxnId:7316200198 Date:30-DEC-26 07:04:15 pm. Download https://bit.ly/nexuspay');
  assert.equal(r.paisa, 10000); assert.equal(r.trx, '7316200198'); assert.equal(r.balance, 10740);
});
test('bKash message with no Ref still parses; text after the date is rejected', () => {
  assert.equal(parseSms('bKash', 'You have received Tk 5.00 from 01700000000. Fee Tk 0.00. Balance Tk 9.00. TrxID ABCDEF12 at 31/12/2026 13:22').kind, 'payment');
  assert.equal(parseSms('bKash', 'You have received Tk 5.00 from 01700000000. Fee Tk 0.00. Balance Tk 9.00. TrxID ABCDEF12 at 31/12/2026 13:22 extra').kind, 'balance');
});

import { parseNagadNotif, NAGAD_PKG } from '../../supabase/functions/pay-ingest/parse.ts';
test('nagad notification', () => {
  const t = 'রিসিভড মানি\nটাকার পরিমাণ: 50 টাকা, অ্যাকাউন্ট: 01715-527599';
  assert.deepEqual(parseNagadNotif(NAGAD_PKG, t), { paisa: 5000, number: '01715527599' });
  assert.deepEqual(parseNagadNotif(NAGAD_PKG, 'রিসিভড মানি টাকার পরিমাণ: ১,২৫০ টাকা, অ্যাকাউন্ট: ০১৭১৫-৫২৭৫৯৯'), { paisa: 125000, number: '01715527599' });
  assert.equal(parseNagadNotif('com.evil.app', t), null);
  assert.equal(parseNagadNotif(NAGAD_PKG, 'সেন্ড মানি টাকার পরিমাণ: 50 টাকা, অ্যাকাউন্ট: 01715-527599'), null);
});
test('nagad sms sender number', () => {
  const r = parseSms('NAGAD', 'Money Received. Amount: Tk 50.00 Sender: 01715527599 Ref: N/A TxnID: 76KRCY6A Balance: Tk 100.00 31/12/2026 23:01');
  assert.equal(r?.sender, '01715527599');
});

test('sender number: bKash full number, Rocket last digits', () => {
  assert.equal(parseSms('bKash', bk('100.00', '500.00', 'AAA1BBB2CC', '31/12/2026 13:22').replace('01700000000', '01811112222'))?.sender, '01811112222');
  assert.equal(parseSms('16216', rk('100.00', 'Tk0', '200.00', '7316200198', '30-DEC-26 07:04:15 pm'))?.tail, '240');
});
