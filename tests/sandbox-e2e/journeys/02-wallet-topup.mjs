// Journey 2: Guest tops up the wallet, Admin verifies the payment; Listener withdraws.
// Uses the live cash_request RPC unchanged; Admin reviews through admin_review_cash_checked (permission + reason +
// the unchanged live admin_review_cash + audit; the live RPC itself is locked to staff since 20261217000200). All amounts are taka/paisa.
import assert from 'node:assert/strict';
import { parseTaka, validateCashRequestPaisa } from '@opurnota/shared-core';

export default async function walletTopUp(w) {
  const { client, rows, one, as, account, wallet, code, msg } = w;
  const t = w.counter('topup');
  const guest = await account('a');
  const listener = await account('b');
  const admin = await account('admin');

  // App side: the Guest types "৫০০" (Bangla digits) -> 50000 paisa, validated like the live web.
  const typed = parseTaka('৫০০');
  assert.equal(typed, 50_000);
  assert.deepEqual(validateCashRequestPaisa('deposit', typed), { valid: true, paisa: 50_000 });
  assert.equal(validateCashRequestPaisa('withdrawal', 9_999).valid, false);
  t.check('app parses ৳500 typed in Bangla digits to 50000 paisa and applies live limits');

  const deposit = w.uuid();
  await as(guest, (c) => c.query("SELECT public.cash_request($1,'deposit',$2)", [deposit, typed]));
  await as(guest, (c) => c.query("SELECT public.cash_request($1,'deposit',$2)", [deposit, typed]));
  assert.equal(Number((await one('SELECT count(*) FROM public.cash_requests WHERE id=$1', [deposit])).count), 1);
  assert.equal(await wallet(guest), 0);
  t.check('top-up request is pending (no money yet) and a double tap creates one request');

  await as(listener, (c) => assert.rejects(() => c.query("SELECT public.cash_request($1,'deposit',1000)", [w.uuid()]), code('42501')));
  t.check('a Listener cannot create a top-up');
  await as(admin, (c) => assert.rejects(() => c.query("SELECT public.admin_review_cash_checked($1,'approved','bkash','SYNTHE2E1','e2e no mfa')", [deposit]), code('42501')), { aal: 'aal1' });
  t.check('Admin without MFA cannot approve a top-up');
  await as(admin, (c) => assert.rejects(() => c.query("SELECT public.admin_review_cash_checked($1,'approved','bkash','x','e2e bad ref')", [deposit]), msg('Invalid payment reference')));
  t.check('approval needs a valid bKash/Nagad/Rocket reference');

  await as(admin, (c) => c.query("SELECT public.admin_review_cash_checked($1,'approved','bkash','SYNTHE2E1','e2e bKash checked')", [deposit]));
  await as(admin, (c) => assert.rejects(() => c.query("SELECT public.admin_review_cash_checked($1,'approved','bkash','SYNTHE2E1','e2e double tap')", [deposit]), msg('Request already processed')));
  assert.equal(await wallet(guest), 50_000);
  assert.deepEqual((await rows("SELECT kind, paisa::int FROM public.cash_ledger WHERE user_id=$1", [guest])), [{ kind: 'deposit', paisa: 50_000 }]);
  t.check('approved top-up adds ৳500 once, with one deposit ledger row');

  const rejected = w.uuid();
  await as(guest, (c) => c.query("SELECT public.cash_request($1,'deposit',20000)", [rejected]));
  await as(admin, (c) => c.query("SELECT public.admin_review_cash_checked($1,'rejected',NULL,NULL,'e2e no payment found')", [rejected]));
  assert.equal(await wallet(guest), 50_000);
  t.check('rejected top-up adds nothing');

  // Listener payout: reserve on request, refund on rejection.
  await w.fund(listener, 30_000);
  const payout = w.uuid();
  await as(listener, (c) => assert.rejects(() => c.query("SELECT public.cash_request($1,'withdrawal',5000,'bkash','01700000000')", [w.uuid()]), msg('Invalid withdrawal details')));
  t.check('withdrawal below ৳100 is refused');
  await as(listener, (c) => c.query("SELECT public.cash_request($1,'withdrawal',20000,'nagad','01700000009')", [payout]));
  assert.equal(await wallet(listener), 10_000);
  t.check('withdrawal request reserves the amount from the Listener balance');
  await as(listener, (c) => assert.rejects(() => c.query("SELECT public.cash_request($1,'withdrawal',20000,'nagad','01700000009')", [w.uuid()]), msg('Insufficient cash balance')));
  t.check('cannot withdraw more than the balance');
  await as(admin, (c) => c.query("SELECT public.admin_review_cash_checked($1,'rejected',NULL,NULL,'e2e listener asked to cancel')", [payout]));
  assert.equal(await wallet(listener), 30_000);
  t.check('rejected withdrawal returns the reserved money');

  const ledgerOk = await one('SELECT count(*)::int n FROM public.cash_wallets w WHERE w.user_id = ANY($1) AND w.balance_paisa <> (SELECT coalesce(sum(paisa),0) FROM public.cash_ledger l WHERE l.user_id=w.user_id)', [[guest, listener]]);
  assert.equal(ledgerOk.n, 0);
  t.check('Guest and Listener wallets equal their ledgers');
  void client;
  return t.count;
}
