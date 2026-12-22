// Journey 8: Listener payout (plan step 8) on the sandbox payout server (20261217000000_listener_payout.sql).
// Listener adds a bKash / Nagad / bank account, asks for money, Admin finance pays or rejects.
// Rules: KYC before payout, suspended accounts blocked, open booking due kept back, taka/paisa only,
// every admin action needs payouts.manage + reason and is audited, money only through the live ledger.
import assert from 'node:assert/strict';
import { checkPayout } from '../../../packages/shared-core/src/payout.ts';

export default async function payout(w) {
  const { client, one, rows, as, account, wallet, code, msg, uuid } = w;
  const t = w.counter('payout');
  const owner = await account('admin', { nickname: 'Synthetic payout owner' });
  const finance = await account('admin', { nickname: 'Synthetic payout finance' });
  const support = await account('admin', { nickname: 'Synthetic payout support' });
  for (const [id, role] of [[owner, 'owner'], [finance, 'finance'], [support, 'support']]) {
    await client.query('INSERT INTO admin_core.staff_roles(user_id, roles, updated_by) VALUES ($1, ARRAY[$2], $1) ON CONFLICT (user_id) DO UPDATE SET roles = EXCLUDED.roles', [id, role]);
  }
  const listener = await account('b', { balance: 100_000 });
  const guest = await account('a', { balance: 50_000 });
  const ageAccounts = (id) => client.query("UPDATE payout.accounts SET created_at = now() - interval '2 days' WHERE listener_id = $1", [id]);
  const makeDue = (id, dueOn) => client.query('UPDATE payout.requests SET due_on = $2 WHERE id = $1', [id, dueOn]);
  const today = (await one("SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date d")).d;

  // Accounts ---------------------------------------------------------------------------------------
  await as(guest, (c) => assert.rejects(() => c.query("SELECT public.payout_add_account('bkash','Guest Name','01711111111')"), code('42501')));
  await as(listener, async (c) => {
    await assert.rejects(() => c.query("SELECT public.payout_add_account('bkash','Rahim Uddin','0171111')"), msg('Invalid payout account'));
    await assert.rejects(() => c.query("SELECT public.payout_add_account('bank','Rahim Uddin','12345678','Sonali Bank','Motijheel','12345')"), msg('Invalid payout account'));
    await assert.rejects(() => c.query("SELECT public.payout_add_account('rocket','Rahim Uddin','01711111111')"), msg('Invalid payout account'));
  });
  t.check('a Guest cannot add payout accounts; wrong mobile / bank / routing numbers and unknown methods are refused');

  const bkash = (await as(listener, (c) => c.query("SELECT public.payout_add_account('bkash','Rahim Uddin','01711111111') id"))).rows[0].id;
  const again = (await as(listener, (c) => c.query("SELECT public.payout_add_account('bkash','Rahim Uddin',' 01711111111 ') id"))).rows[0].id;
  const bank = (await as(listener, (c) => c.query("SELECT public.payout_add_account('bank','Rahim Uddin','0123456789012','Sonali Bank','Motijheel','200270524') id"))).rows[0].id;
  assert.equal(again, bkash);
  const mine = (await as(listener, (c) => c.query('SELECT * FROM public.payout_my_accounts()'))).rows;
  assert.equal(mine.length, 2);
  assert.ok((await one("SELECT count(*)::int n FROM public.support_messages WHERE user_id=$1 AND source_key LIKE 'payout_account:%'", [listener])).n === 2);
  t.check('Listener adds bKash and bank accounts (same number twice = one account) and gets a security notice for each');

  // Request rules ---------------------------------------------------------------------------------
  const req = (amount, acc = bkash, id = uuid(), who = listener) => as(who, (c) => c.query('SELECT public.payout_request($1,$2,$3) id', [id, acc, amount]));
  // KYC is an admin switch, OFF by default (GK 2026-12-15: optional for now).
  const noKyc = await account('b', { balance: 50_000 });
  const noKycAccount = (await as(noKyc, (c) => c.query("SELECT public.payout_add_account('bkash','Jamal Hossain','01755555555') id"))).rows[0].id;
  await ageAccounts(noKyc);
  assert.equal((await as(noKyc, (c) => c.query('SELECT public.payout_my_summary() s'))).rows[0].s.kycRequired, false);
  await req(20_000, noKycAccount, uuid(), noKyc);
  assert.equal(await wallet(noKyc), 30_000);
  assert.equal(checkPayout({ kyc: 'not_submitted', availablePaisa: 50_000, duePaisa: 0, amountPaisa: 20_000, hasAccount: true }), null);
  t.check('KYC switch OFF (default): a Listener without KYC can ask for a payout, server and app agree');

  await as(finance, (c) => c.query("SELECT public.admin_payout_set_settings(10000,5000000,3,24,true,'e2e KYC on')"));
  await assert.rejects(() => req(20_000), msg('KYC required'));
  await as(listener, (c) => c.query("SELECT public.kyc_submit('Rahim Uddin','1995-04-01','nid','4321')"));
  await assert.rejects(() => req(20_000), msg('KYC required'));
  const kycId = (await one('SELECT id FROM admin_core.kyc_requests WHERE listener_id=$1', [listener])).id;
  await as(owner, (c) => c.query("SELECT public.admin_review_kyc($1,'approve','e2e NID checked')", [kycId]));
  assert.equal(checkPayout({ kyc: 'pending', availablePaisa: 100_000, duePaisa: 0, amountPaisa: 20_000, hasAccount: true, kycRequired: true }) !== null, true);
  t.check('admin turns the KYC switch ON (reason + audit): then no payout request without approved KYC (pending is not enough), same rule as the app');

  await assert.rejects(() => req(20_000), msg('New payout account on hold'));
  t.check('a newly added account waits 24 hours before money can go to it (stolen-phone protection)');
  await ageAccounts(listener);

  await assert.rejects(() => req(9_999), msg('Payout amount out of range'));
  await assert.rejects(() => req(5_000_001), msg('Payout amount out of range'));
  await assert.rejects(() => req(200_000), msg('Insufficient payout balance'));
  const other = await account('b');
  const othersAccount = (await as(other, (c) => c.query("SELECT public.payout_add_account('nagad','Karim Ali','01822222222') id"))).rows[0].id;
  await assert.rejects(() => req(20_000, othersAccount), msg('Payout account not found'));
  t.check('amount below ৳100, above ৳50,000, above the balance, or to someone else\'s account is refused');

  const first = uuid();
  await req(30_000, bkash, first);
  await req(30_000, bkash, first);
  await assert.rejects(() => req(31_000, bkash, first), msg('Request reference already used'));
  assert.equal(await wallet(listener), 70_000);
  assert.equal(Number((await one("SELECT count(*) FROM public.cash_ledger WHERE source=$1 AND kind='withdrawal'", [first])).count), 1);
  const sum = (await as(listener, (c) => c.query('SELECT public.payout_my_summary() s'))).rows[0].s;
  assert.equal(sum.balancePaisa, 70_000);
  assert.equal(sum.pendingPaisa, 30_000);
  assert.equal(sum.kycVerified, true);
  t.check('request reserves the money once from the wallet (double tap = one request, one ledger row); summary shows it');

  // Open booking due is kept back.
  const slot = (await one("INSERT INTO booking.slots(listener_id,starts_at,ends_at,max_minutes,mode) VALUES ($1, now()-interval '3 days', now()-interval '3 days'+interval '30 minutes', 30, 'audio') RETURNING id", [listener])).id;
  const booking = (await one("INSERT INTO booking.bookings(slot_id,guest_id,listener_id,media,starts_at,ends_at,customer_paisa,listener_paisa,reserved_paisa,status) VALUES ($1,$2,$3,'audio',now()-interval '3 days',now()-interval '3 days'+interval '10 minutes',500,250,5000,'listener_no_show') RETURNING id", [slot, guest, listener])).id;
  await client.query('INSERT INTO booking.dues(listener_id,booking_id,original_paisa,remaining_paisa) VALUES ($1,$2,50000,50000)', [listener, booking]);
  await assert.rejects(() => req(30_000, bank), msg('Insufficient payout balance'));
  await req(20_000, bank);
  assert.equal(checkPayout({ kyc: 'verified', availablePaisa: 70_000, duePaisa: 50_000, amountPaisa: 30_000, hasAccount: true, kycRequired: true }) !== null, true);
  t.check('open booking penalty due is kept back: ৳700 balance with ৳500 due allows only ৳200 (server and app agree)');
  await client.query("UPDATE booking.dues SET remaining_paisa=0, status='cancelled', closed_at=now() WHERE booking_id=$1", [booking]);

  await req(10_000, bkash);
  await assert.rejects(() => req(10_000, bkash), msg('Too many open payout requests'));
  t.check('at most 3 open requests at a time');
  await as(listener, (c) => assert.rejects(() => c.query('SELECT public.payout_remove_account($1)', [bkash]), msg('Account has an open payout request')));
  t.check('an account with an open request cannot be removed');

  // Listener cancels a pending request: money back, once.
  const third = (await one("SELECT id FROM payout.requests WHERE listener_id=$1 AND paisa=10000", [listener])).id;
  const before = await wallet(listener);
  await as(listener, (c) => c.query('SELECT public.payout_cancel($1)', [third]));
  await as(listener, (c) => assert.rejects(() => c.query('SELECT public.payout_cancel($1)', [third]), msg('Only a pending request can be cancelled')));
  await as(other, (c) => assert.rejects(() => c.query('SELECT public.payout_cancel($1)', [first]), msg('Payout request not found')));
  assert.equal(await wallet(listener), before + 10_000);
  t.check('Listener can cancel own pending request (money returned once); nobody else can');

  // Admin -----------------------------------------------------------------------------------------
  const supportQueue = (await as(support, (c) => c.query("SELECT * FROM public.admin_payout_requests('pending')").catch((e) => e)));
  assert.equal(supportQueue.code, '42501');
  const viewer = await account('admin');
  await client.query("INSERT INTO admin_core.staff_roles(user_id, roles, updated_by) VALUES ($1, ARRAY['viewer'], $2)", [viewer, owner]);
  const viewed = (await as(viewer, (c) => c.query("SELECT * FROM public.admin_payout_requests('pending')"))).rows.find((r) => r.id === first);
  assert.equal(viewed.account_number, '•••••••1111');
  assert.equal(viewed.legal_name, 'Rahim Uddin');
  assert.equal(viewed.kyc_verified, true);
  await as(viewer, (c) => assert.rejects(() => c.query("SELECT public.admin_payout_approve($1,'viewer tries')", [first]), code('42501')));
  const financeRow = (await as(finance, (c) => c.query("SELECT * FROM public.admin_payout_requests('pending')"))).rows.find((r) => r.id === first);
  assert.equal(financeRow.account_number, '01711111111');
  t.check('support cannot see the payout queue; viewer sees it with the number masked but cannot act; finance sees the full number');

  await as(finance, async (c) => {
    await assert.rejects(() => c.query("SELECT public.admin_payout_approve($1,' ')", [first]), msg('Reason required'));
    await c.query("SELECT public.admin_payout_approve($1,'e2e checked earnings')", [first]);
    await assert.rejects(() => c.query("SELECT public.admin_payout_approve($1,'twice')", [first]), msg('Request already processed'));
  });
  await makeDue(first, '2999-01-01');
  await as(finance, (c) => assert.rejects(() => c.query("SELECT public.admin_payout_mark_paid($1,'TRX12345','e2e sent')", [first]), msg('Payout is not due')));
  await makeDue(first, today);
  await as(finance, (c) => assert.rejects(() => c.query("SELECT public.admin_payout_mark_paid($1,'bad ref!','e2e sent')", [first]), msg('Invalid payment reference')));
  t.check('approve needs a reason and happens once; payment only on the payout calendar day and with a valid reference');

  // KYC revoked or suspended after the request: cannot be paid.
  await as(owner, (c) => c.query("SELECT public.admin_revoke_kyc($1,'e2e document doubt')", [listener]));
  await as(finance, (c) => assert.rejects(() => c.query("SELECT public.admin_payout_mark_paid($1,'TRX12345','e2e sent')", [first]), msg('KYC required')));
  await as(listener, (c) => c.query("SELECT public.kyc_submit('Rahim Uddin','1995-04-01','nid','4321')"));
  const kyc2 = (await one("SELECT id FROM admin_core.kyc_requests WHERE listener_id=$1 AND status='pending'", [listener])).id;
  await as(owner, (c) => c.query("SELECT public.admin_review_kyc($1,'approve','e2e re-checked')", [kyc2]));
  await as(owner, (c) => c.query("SELECT public.admin_set_suspended_checked($1,true,'e2e fraud check')", [listener]));
  await as(finance, (c) => assert.rejects(() => c.query("SELECT public.admin_payout_mark_paid($1,'TRX12345','e2e sent')", [first]), msg('account_blocked')));
  await assert.rejects(() => req(10_000), msg('account_blocked'));
  await as(owner, (c) => c.query("SELECT public.admin_set_suspended_checked($1,false,'e2e cleared')", [listener]));
  t.check('with the KYC switch ON, revoked KYC cannot be paid; a suspended account cannot be paid or ask for money');

  const walletBeforePaid = await wallet(listener);
  await as(finance, (c) => c.query("SELECT public.admin_payout_mark_paid($1,'trx12345','e2e sent by bKash')", [first]));
  assert.equal(await wallet(listener), walletBeforePaid);
  const paidRow = await one('SELECT status, ref FROM payout.requests WHERE id=$1', [first]);
  assert.deepEqual(paidRow, { status: 'paid', ref: 'TRX12345' });
  await as(finance, (c) => assert.rejects(() => c.query("SELECT public.admin_payout_reject($1,'too late')", [first]), msg('Request already processed')));
  t.check('mark paid: no second ledger move, reference saved upper-case; a paid request cannot be rejected (no double money)');

  const second = (await one("SELECT id FROM payout.requests WHERE listener_id=$1 AND paisa=20000", [listener])).id;
  const fourth = uuid();
  await req(10_000, bkash, fourth);
  await makeDue(fourth, today);
  await as(finance, (c) => assert.rejects(() => c.query("SELECT public.admin_payout_mark_paid($1,'TRX12345','e2e reuse ref')", [fourth]), msg('Payment reference already used')));
  const beforeReject = await wallet(listener);
  await as(finance, (c) => c.query("SELECT public.admin_payout_reject($1,'e2e bank name mismatch')", [second]));
  assert.equal(await wallet(listener), beforeReject + 20_000);
  assert.equal(Number((await one("SELECT count(*) FROM public.cash_ledger WHERE source=$1 AND kind='refund'", [second])).count), 1);
  t.check('same bKash/Nagad/bank reference twice is refused; reject returns the reserved money exactly once');

  // Admin cannot pay itself.
  const adminListener = listener;
  await client.query(`SELECT set_config('request.jwt.claims','{"role":"service_role"}',false)`);
  await client.query("UPDATE public.profiles SET role='admin' WHERE id=$1", [adminListener]);
  await client.query("INSERT INTO admin_core.staff_roles(user_id, roles, updated_by) VALUES ($1, ARRAY['finance'], $2)", [adminListener, owner]);
  const pendingOwn = uuid();
  await client.query("INSERT INTO payout.requests(id,listener_id,account_id,method,account_name,account_number,paisa,due_on) VALUES ($1,$2,$3,'bkash','Rahim Uddin','01711111111',10000,$4)", [pendingOwn, adminListener, bkash, today]);
  await as(adminListener, (c) => assert.rejects(() => c.query("SELECT public.admin_payout_mark_paid($1,'SELF0001','self')", [pendingOwn]), msg('You cannot review your own payout')));
  await client.query('DELETE FROM payout.requests WHERE id=$1', [pendingOwn]);
  await client.query('DELETE FROM admin_core.staff_roles WHERE user_id=$1', [adminListener]);
  await client.query(`SELECT set_config('request.jwt.claims','{"role":"service_role"}',false)`);
  await client.query("UPDATE public.profiles SET role='b' WHERE id=$1", [adminListener]);
  t.check('a staff member cannot review their own payout');

  const audits = (await rows("SELECT action, reason FROM admin_core.audit_log WHERE target_id = ANY($1) ORDER BY id", [[first, second]])).map((r) => r.action);
  assert.deepEqual(audits, ['payout.approve', 'payout.paid', 'payout.reject']);
  const notices = Number((await one("SELECT count(*) FROM public.support_messages WHERE user_id=$1 AND source_key IN ($2,$3)", [listener, `payout_paid:${first}`, `payout_reject:${second}`])).count);
  assert.equal(notices, 2);
  t.check('every admin money action is in the audit log with its reason; Listener gets a message for paid and rejected');

  // Settings + finance report ---------------------------------------------------------------------
  await as(viewer, (c) => assert.rejects(() => c.query("SELECT public.admin_payout_set_settings(10000,5000000,3,0,false,'viewer')"), code('42501')));
  await as(finance, async (c) => {
    await assert.rejects(() => c.query("SELECT public.admin_payout_set_settings(50,5000000,3,0,true,'too low')"), msg('Invalid payout settings'));
    await c.query("SELECT public.admin_payout_set_settings(10000,5000000,3,0,true,'e2e no hold')");
  });
  const fresh = (await as(listener, (c) => c.query("SELECT public.payout_add_account('nagad','Rahim Uddin','01933333333') id"))).rows[0].id;
  await req(10_000, fresh);
  await as(finance, (c) => c.query("SELECT public.admin_payout_set_settings(10000,5000000,3,24,false,'e2e restore defaults')"));
  t.check('finance changes payout limits with a reason (bad values refused); hold 0 lets a new account be used at once');

  const summary = (await as(finance, (c) => c.query("SELECT public.admin_finance_summary($1::date,$1::date) s", [today]))).rows[0].s;
  assert.ok(Number(summary.totals.paid) >= 30_000, `paid ${summary.totals.paid}`);
  assert.ok(Number(summary.totals.returned) >= 30_000, `returned ${summary.totals.returned}`);
  const paidInReport = Number((await one("SELECT coalesce(sum(paisa),0) s FROM admin_core.withdrawal_requests WHERE origin='native' AND status='paid'")).s);
  assert.equal(paidInReport, 30_000);
  assert.ok(Number(summary.open.payout_pending_paisa) >= 10_000);
  t.check('finance report counts native payouts (paid, returned and pending) together with the live withdrawals');
  await client.query('DELETE FROM admin_core.staff_roles');

  return t.count;
}
