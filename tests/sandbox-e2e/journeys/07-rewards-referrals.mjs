// Journey 7: V3 reward balance (D1, D6, D11) and referral settlement (D5, D7), the whole way from task to wallet.
//
// The cash and referral flags are locked OFF and no RPC can unlock them (journey 5). To test the money path
// for the day the owner approves it, this journey flips them with a superuser UPDATE, clearly marked as a
// SIMULATED APPROVAL, and locks them again at the end. Time passing (hold days, referral window) is simulated
// by moving stored timestamps back.
import assert from 'node:assert/strict';

export default async function rewardsAndReferrals(w) {
  const { client, rows, one, as, account, wallet, rate, code, msg, simulateApprovedFlag, relockFlag } = w;
  const t = w.counter('rewards');
  const admin = await account('admin');
  const L1 = await account('b');
  const L2 = await account('b');
  const ledgerOf = async (id) => rows('SELECT kind, paisa::int FROM public.cash_ledger WHERE user_id=$1 ORDER BY created_at', [id]);
  const myRewards = (id) => as(id, (c) => c.query('SELECT held_paisa::int, awaiting_kyc_paisa::int, released_paisa::int FROM public.v3_my_rewards()').then((r) => r.rows[0]));
  const release = () => as(admin, (c) => c.query("SELECT public.v3_admin_release_due_rewards('e2e weekly release run') n").then((r) => r.rows[0].n));

  // SIMULATED APPROVAL (sandbox only).
  await simulateApprovedFlag('opportunity.cash_rewards_enabled', true);
  await simulateApprovedFlag('opportunity.referral_rewards_enabled', true);
  await as(admin, (c) => c.query("SELECT public.v3_admin_set_feature_flag('opportunity.centre_enabled',true,'e2e open opportunity centre')"));
  t.check('setup: Opportunity Centre on; cash + referral flags unlocked by SIMULATED owner approval (superuser, sandbox only)');

  await as(admin, (c) => assert.rejects(() => c.query('SELECT public.v3_admin_set_reward_settings(7,30,50,2000,NULL)'), msg('reason_required')));
  await as(admin, (c) => c.query("SELECT public.v3_admin_set_reward_settings(7,30,50,2000,'e2e reward policy: 7-day hold, 30-day window')"));
  await as(L1, (c) => assert.rejects(() => c.query("SELECT public.v3_admin_set_reward_settings(0,30,0,10000,'listener tries')"), code('42501')));
  t.check('Admin sets hold 7 days, referral window 30 days, ৳0.50/min expense, 20% share (reason required, admin only)');

  // --- Cash task -> held -> released once (D1, D6) ---------------------------------------------------------
  const task = await as(admin, async (c) => {
    const id = (await c.query("SELECT public.v3_admin_save_task(NULL,'creative_content','পোস্টার কাজ','অনুমোদিত প্রচারণা পোস্টার জমা দিন।','manual','link','badge',NULL,NULL,NULL,true,true,true,'e2e cash task') id")).rows[0].id;
    await c.query("SELECT public.v3_admin_set_task_reward($1,'cash',5000,'e2e fixed reward ৳50')", [id]);
    return id;
  });
  const pid = await as(L1, (c) => c.query('SELECT public.v3_start_task($1) id', [task]).then((r) => r.rows[0].id));
  await as(admin, (c) => c.query("SELECT public.v3_admin_set_task_reward($1,'cash',8000,'e2e raise reward to ৳80')", [task]));
  assert.equal((await one('SELECT locked_reward_paisa FROM growth.task_participations WHERE id=$1', [pid])).locked_reward_paisa, 5000);
  t.check('Listener accepts a ৳50 cash task; a later Admin change does not alter the accepted amount (D6)');

  await as(L1, (c) => assert.rejects(() => c.query("SELECT public.v3_submit_task($1,'https://example.invalid/p',false)", [task]), msg('usage_consent_required')));
  await as(L1, (c) => c.query("SELECT public.v3_submit_task($1,'https://example.invalid/poster',true)", [task]));
  const walletBefore = await wallet(L1);
  await as(admin, (c) => c.query("SELECT public.v3_admin_review_task($1,true,'e2e proof checked')", [pid]));
  assert.deepEqual(await myRewards(L1), { held_paisa: 5000, awaiting_kyc_paisa: 0, released_paisa: 0 });
  assert.equal(await wallet(L1), walletBefore);
  t.check('approved task puts ৳50 in the separate reward balance (held), main wallet unchanged (D1)');

  assert.equal(await release(), 0);
  t.check('release run before the hold ends moves nothing');
  await client.query("UPDATE growth.reward_ledger SET hold_until = now() - interval '1 minute' WHERE listener_id=$1", [L1]);
  assert.equal(await release(), 1);
  assert.equal(await wallet(L1), walletBefore + 5000);
  assert.deepEqual((await ledgerOf(L1)).filter((r) => r.kind === 'bonus'), [{ kind: 'bonus', paisa: 5000 }]);
  assert.deepEqual(await myRewards(L1), { held_paisa: 0, awaiting_kyc_paisa: 0, released_paisa: 5000 });
  t.check('after 7 days one transfer moves ৳50 into the main wallet as a bonus ledger row');
  assert.equal(await release(), 0);
  assert.equal(await wallet(L1), walletBefore + 5000);
  t.check('running release again never pays twice');
  const released = (await one('SELECT id FROM growth.reward_ledger WHERE listener_id=$1', [L1])).id;
  await as(admin, (c) => assert.rejects(() => c.query("SELECT public.v3_admin_reverse_reward($1,'too late to reverse')", [released]), msg('not_held')));
  t.check('a released reward cannot be reversed');

  // --- Reverse while held; blocked listener not paid -------------------------------------------------------
  const pid2 = await as(L2, (c) => c.query('SELECT public.v3_start_task($1) id', [task]).then((r) => r.rows[0].id));
  assert.equal((await one('SELECT locked_reward_paisa FROM growth.task_participations WHERE id=$1', [pid2])).locked_reward_paisa, 8000);
  await as(L2, (c) => c.query("SELECT public.v3_submit_task($1,'https://example.invalid/poster2',true)", [task]));
  await as(admin, (c) => c.query("SELECT public.v3_admin_review_task($1,true,'e2e looked fine')", [pid2]));
  const held2 = (await one('SELECT id FROM growth.reward_ledger WHERE listener_id=$1', [L2])).id;
  await as(admin, (c) => assert.rejects(() => c.query("SELECT public.v3_admin_reverse_reward($1,'')", [held2]), msg('reason_required')));
  await as(admin, (c) => c.query("SELECT public.v3_admin_reverse_reward($1,'e2e plagiarised poster found')", [held2]));
  await client.query("UPDATE growth.reward_ledger SET hold_until = now() - interval '1 minute' WHERE listener_id=$1", [L2]);
  assert.equal(await release(), 0);
  assert.equal(await wallet(L2), 0);
  t.check('Admin reverses a held reward with a reason; it is never paid (a new joiner gets the new ৳80 amount)');

  const L3 = await account('b');
  const pid3 = await as(L3, (c) => c.query('SELECT public.v3_start_task($1) id', [task]).then((r) => r.rows[0].id));
  await as(L3, (c) => c.query("SELECT public.v3_submit_task($1,'https://example.invalid/poster3',true)", [task]));
  await as(admin, (c) => c.query("SELECT public.v3_admin_review_task($1,true,'e2e approved')", [pid3]));
  await client.query("UPDATE growth.reward_ledger SET hold_until = now() - interval '1 minute' WHERE listener_id=$1", [L3]);
  await client.query("INSERT INTO public.support_threads(user_id,nickname,blocked) VALUES($1,'blocked synthetic',true)", [L3]);
  assert.equal(await release(), 0);
  assert.equal(await wallet(L3), 0);
  await client.query('UPDATE public.support_threads SET blocked=false WHERE user_id=$1', [L3]);
  assert.equal(await release(), 1);
  assert.equal(await wallet(L3), 8000);
  t.check('a blocked Listener reward waits; after unblock the next run pays it');

  // --- Referral: code, claim, contribution, settle, KYC, release (D5, D7, D11) ------------------------------
  const ref = await account('b', { nickname: 'Synthetic referrer' });
  const other = await account('b', { nickname: 'Synthetic other listener' });
  const code1 = await as(ref, (c) => c.query('SELECT public.v3_my_referral_code() c').then((r) => r.rows[0].c));
  assert.match(code1, /^[A-Z0-9]{8}$/);
  assert.equal(await as(ref, (c) => c.query('SELECT public.v3_my_referral_code() c').then((r) => r.rows[0].c)), code1);
  t.check('Listener gets one stable 8-character referral code');

  const guest = await account('a', { balance: 20_000 });
  await as(ref, (c) => assert.rejects(() => c.query('SELECT public.v3_claim_referral($1)', [code1]), msg('guest_only')));
  await as(guest, (c) => assert.rejects(() => c.query("SELECT public.v3_claim_referral('ZZZZZZZZ')"), msg('unknown_code')));
  await as(guest, (c) => c.query('SELECT public.v3_claim_referral($1)', [` ${code1.toLowerCase()} `]));
  await as(guest, (c) => assert.rejects(() => c.query('SELECT public.v3_claim_referral($1)', [code1]), msg('already_referred')));
  t.check('new Guest enters the code once (case/space tolerant); Listeners and wrong codes refused');
  const late = await account('a');
  await client.query("UPDATE public.profiles SET created_at = now() - interval '31 days' WHERE id=$1", [late]);
  await as(late, (c) => assert.rejects(() => c.query('SELECT public.v3_claim_referral($1)', [code1]), msg('referral_window_over')));
  t.check('a Guest registered more than 30 days ago cannot claim a code');

  // The Guest's sessions inside the window: one with another Listener (counts), one with the referrer (excluded, D7).
  const audio = await rate('audio');
  async function pastSession(listener, seconds, daysAgo) {
    const call = (await one('INSERT INTO public.calls(caller_id,listener_id) VALUES($1,$2) RETURNING id', [guest, listener])).id;
    const d = (await one(`INSERT INTO public.cash_dispatches(caller_id,listener_id,call_id,media,customer_paisa,listener_paisa,state,media_at,stop_at,free_seconds)
      VALUES($1,$2,$3,'audio',$4,$5,'connected', now() - make_interval(days => $6) - make_interval(secs => $7), now(), 0) RETURNING id`,
      [guest, listener, call, audio.customer_paisa, audio.listener_paisa, daysAgo, seconds])).id;
    await client.query('SELECT support_private.cash_close($1, now() - make_interval(days => $2))', [d, daysAgo]);
    return d;
  }
  await pastSession(other, 125, 10);
  await pastSession(ref, 60, 9);
  await client.query("UPDATE growth.referral_attributions SET registered_at = now() - interval '31 days' WHERE referred_guest_id=$1", [guest]);

  const charge = 3 * audio.customer_paisa;
  const earning = Math.floor((125 * audio.listener_paisa + 30) / 60);
  const expense = 3 * 50;
  const contribution = charge - earning - expense;
  const reward = Math.floor(contribution * 2000 / 10000);
  const preview = await as(admin, (c) => c.query('SELECT usage_paisa::int, listener_paisa::int, expense_paisa::int, refund_paisa::int, contribution_paisa::int, reward_paisa::int FROM public.v3_admin_referral_preview($1)', [guest]).then((r) => r.rows[0]));
  assert.deepEqual(preview, { usage_paisa: charge, listener_paisa: earning, expense_paisa: expense, refund_paisa: 0, contribution_paisa: contribution, reward_paisa: reward });
  t.check(`referral preview: usage ৳${charge / 100} − Listener ৳${earning / 100} − expense ৳${expense / 100} = ৳${contribution / 100}; 20% = ${reward} paisa; session with the referrer excluded (D5, D7)`);

  const fresh = await account('a');
  await as(fresh, (c) => c.query('SELECT public.v3_claim_referral($1)', [code1]));
  await as(admin, (c) => assert.rejects(() => c.query("SELECT public.v3_admin_settle_referral($1,'too early')", [fresh]), msg('window_not_over')));
  t.check('a referral cannot be settled before its 30-day window ends');

  const settled = await as(admin, (c) => c.query("SELECT public.v3_admin_settle_referral($1,'e2e window closed') r", [guest]).then((r) => Number(r.rows[0].r)));
  assert.equal(settled, reward);
  await as(admin, (c) => assert.rejects(() => c.query("SELECT public.v3_admin_settle_referral($1,'e2e again')", [guest]), msg('already_settled')));
  t.check('settlement creates one held referral reward; settling again is refused');

  await client.query("UPDATE growth.reward_ledger SET hold_until = now() - interval '1 minute' WHERE listener_id=$1", [ref]);
  assert.equal(await release(), 0);
  assert.deepEqual(await myRewards(ref), { held_paisa: 0, awaiting_kyc_paisa: reward, released_paisa: 0 });
  t.check('after the hold, an unverified Listener sees "waiting for KYC"; nothing is paid (D11)');
  await client.query('INSERT INTO growth.kyc_verified_listeners(listener_id, verified_by) VALUES($1,$2)', [ref, admin]);
  const refWallet = await wallet(ref);
  assert.equal(await release(), 1);
  assert.equal(await wallet(ref), refWallet + reward);
  t.check('after KYC the referral reward moves to the wallet once');

  const auditActions = (await rows("SELECT DISTINCT action FROM growth.audit_log WHERE action IN ('reward_settings.set','task.set_reward','task.approve','reward.reverse','reward.release_due','referral.settle')")).map((r) => r.action).sort();
  assert.deepEqual(auditActions, ['referral.settle', 'reward.release_due', 'reward.reverse', 'reward_settings.set', 'task.approve', 'task.set_reward']);
  t.check('every reward and referral money step is in the audit log');

  // Lock again so later code sees production state.
  await relockFlag('opportunity.cash_rewards_enabled');
  await relockFlag('opportunity.referral_rewards_enabled');
  assert.equal(Number((await one('SELECT count(*) FROM growth.feature_flags WHERE locked_off AND enabled')).count), 0);
  await as(L1, (c) => assert.rejects(() => c.query('SELECT public.v3_start_task($1)', [task]), msg('feature_off:opportunity.cash_rewards_enabled')));
  t.check('flags locked again: cash tasks are refused');
  return t.count;
}
