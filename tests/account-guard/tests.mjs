import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const device = (n) => sha(`synthetic-device-${n}`);

export async function runAccountGuardTests(client, { before, after }) {
  let checks = 0;
  const ok = (label) => { checks += 1; console.log(`PASS ${label}`); };
  const q = (text, params) => client.query(text, params);

  async function as(role, claims, callback) {
    await q("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify(claims)]);
    await q(`SET ROLE ${role}`);
    try { return await callback(); } finally { await q('RESET ROLE'); }
  }
  const asAnon = (cb) => as('anon', {}, cb);
  const asUser = (id, cb, aal = 'aal1') => as('authenticated', { sub: id, role: 'authenticated', aal }, cb);
  const asService = (cb) => as('service_role', { role: 'service_role' }, cb);

  // Same insert GoTrue makes on signUp.
  async function signup(identity, meta = {}) {
    const id = crypto.randomUUID();
    const email = identity.includes('@') ? identity : `${identity}@kothabolar.app`;
    await q('INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES($1,$2,$3)', [id, email, JSON.stringify(meta)]);
    return id;
  }
  async function rejects(run, message) {
    await q('SAVEPOINT t');
    try { await run(); } catch (e) { if (process.env.DEBUG) console.log('rejected:', e.message); await q('ROLLBACK TO SAVEPOINT t'); assert.match(e.message, message); return; }
    await q('RELEASE SAVEPOINT t');
    assert.fail(`expected ${message}`);
  }
  const setFlag = (key, enabled) => q('UPDATE growth.feature_flags SET enabled=$2 WHERE key=$1', [key, enabled]);
  const profile = async (id) => (await q('SELECT phone, role, nickname FROM public.profiles WHERE id=$1', [id])).rows[0];
  const meta = async (id) => (await q('SELECT raw_user_meta_data m FROM auth.users WHERE id=$1', [id])).rows[0].m;

  await q('BEGIN');

  // --- additive only --------------------------------------------------------------------------
  const removed = before.filter((k) => !after.includes(k));
  const added = after.filter((k) => !before.includes(k));
  assert.deepEqual(removed, [], 'nothing live changed or removed');
  for (const k of added) {
    assert.match(k, /^(fn:(public\.)?(account_guard_|admin_account_guard_|admin_sms_|admin_registration_otp_)|trg:auth\.users\.account_guard_before_user_insert$)/, k);
  }
  assert.ok(added.includes('trg:auth.users.account_guard_before_user_insert'));
  ok(`migration is additive (${added.length} new objects, 0 live objects changed)`);

  const backfill = (await q("SELECT identity, e164, kind FROM account_guard.phone_identities WHERE user_id='00000000-0000-4000-8000-000000000001'")).rows[0];
  assert.deepEqual(backfill, { identity: '01811111111', e164: '+8801811111111', kind: 'bd' });
  ok('existing Bangladesh account is backfilled into phone identities');

  // --- public config --------------------------------------------------------------------------
  const config = await asAnon(async () => (await q("SELECT public.account_guard_public_config('b') c")).rows[0].c);
  assert.equal(config.international_enabled, true);
  assert.equal(config.otp_required, false);
  assert.equal(config.passkey_enabled, false);
  assert.equal(config.biometric_enabled, true);
  assert.equal(config.otp_expiry_seconds, 180);
  assert.equal(config.min_age, 18);
  ok('anon reads config: international ON, OTP OFF, passkey OFF, biometric ON by default');

  await asAnon(async () => {
    await rejects(() => q('SELECT * FROM account_guard.settings'), /permission denied/);
    await rejects(() => q('SELECT * FROM account_guard.phone_identities'), /permission denied/);
    await rejects(() => q("SELECT * FROM account_guard.otp_issue('01712345678','a',null)"), /permission denied/);
    await rejects(() => q("SELECT * FROM public.account_guard_otp_issue_service('01712345678','a',null)"), /permission denied/);
  });
  await asUser('00000000-0000-4000-8000-000000000001', async () => {
    await rejects(() => q("SELECT * FROM public.account_guard_otp_issue_service('01712345678','a',null)"), /permission denied/);
  });
  ok('anon cannot read guard tables or issue OTP codes');

  // --- live web signup keeps working ------------------------------------------------------------
  const live = await signup('01712345678', { phone: '01712345678', role: 'a', nickname: 'Live web' });
  assert.deepEqual(await profile(live), { phone: '01712345678', role: 'a', nickname: 'Live web' });
  assert.deepEqual(await meta(live), { phone: '01712345678', role: 'a', nickname: 'Live web' });
  assert.equal((await q('SELECT count(*)::int n FROM public.wallets WHERE user_id=$1', [live])).rows[0].n, 1);
  const liveAge = (await q('SELECT birth_date, confirmed_18, source FROM account_guard.age_attestations WHERE user_id=$1', [live])).rows[0];
  assert.deepEqual(liveAge, { birth_date: null, confirmed_18: false, source: 'unknown' });
  ok('live-website style BD signup is unchanged (profile, wallet, metadata) and recorded');

  const admin = await signup('owner@opurnota.app', { role: 'admin', nickname: 'Owner' });
  await q('SET LOCAL session_replication_role = replica'); // promote the synthetic admin (trusted process)
  await q("UPDATE public.profiles SET role='admin' WHERE id=$1", [admin]);
  await q('SET LOCAL session_replication_role = origin');
  assert.equal((await q('SELECT count(*)::int n FROM account_guard.phone_identities WHERE user_id=$1', [admin])).rows[0].n, 0);
  ok('non-phone accounts (admin email) pass through untouched');

  // --- native BD + international signup --------------------------------------------------------
  const nativeBd = await signup('01912345678', {
    phone: '01912345678', role: 'b', nickname: 'Native', birth_date: '1999-05-20', device_hash: device(1), platform: 'android', client: 'native', age_confirmed: true,
  });
  assert.deepEqual(await meta(nativeBd), { phone: '01912345678', role: 'b', nickname: 'Native', client: 'native', age_confirmed: true });
  const nAge = (await q("SELECT birth_date::text b, confirmed_18, source FROM account_guard.age_attestations WHERE user_id=$1", [nativeBd])).rows[0];
  assert.deepEqual(nAge, { b: '1999-05-20', confirmed_18: true, source: 'native' });
  assert.equal((await q('SELECT count(*)::int n FROM account_guard.device_signals WHERE user_id=$1', [nativeBd])).rows[0].n, 1);
  ok('native signup stores birth date + device hash and strips them from auth metadata');

  const uk = await signup('00447911123456', { phone: '00447911123456', role: 'a', nickname: 'UK', birth_date: '1990-01-01', client: 'native' });
  assert.equal((await profile(uk)).phone, '+447911123456');
  const ukId = (await q('SELECT identity, e164, kind FROM account_guard.phone_identities WHERE user_id=$1', [uk])).rows[0];
  assert.deepEqual(ukId, { identity: '00447911123456', e164: '+447911123456', kind: 'intl' });
  ok('international signup works; profile phone shows +E.164');

  await rejects(() => signup('01612345678', { role: 'a', birth_date: '2015-01-01' }), /under_18/);
  ok('under-18 birth date is refused by the server');

  for (const bad of ['0088017123456', '12345', '0012', '0044791112345678901', '+447911123456']) {
    await rejects(() => signup(bad, { role: 'a' }), /invalid_phone_identity/);
  }
  ok('malformed or +880-as-international identities are refused');

  await setFlag('auth.international_phone_enabled', false);
  await rejects(() => signup('0033612345678', { role: 'a' }), /international_disabled/);
  assert.equal((await asAnon(() => q("SELECT public.account_guard_precheck('0033612345678','a','1990-01-01') r"))).rows[0].r.error, 'international_disabled');
  await signup('01512345678', { role: 'a' });
  await setFlag('auth.international_phone_enabled', true);
  ok('admin switch OFF blocks international signup, Bangladesh still works');

  // --- precheck --------------------------------------------------------------------------------
  const pre = async (identity, birth, dh = null) => (await asAnon(() => q('SELECT public.account_guard_precheck($1,$2,$3,$4) r', [identity, 'a', birth, dh]))).rows[0].r;
  assert.deepEqual(await pre('01711111111', '1990-01-01'), { ok: true, otp_required: false });
  assert.equal((await pre('01811111111', '1990-01-01')).error, 'already_registered');
  assert.equal((await pre('00447911123456', '1990-01-01')).error, 'already_registered');
  assert.equal((await pre('01711111111', '2012-01-01')).error, 'under_18');
  assert.equal((await pre('01711111111', null)).error, 'birth_date_required');
  assert.equal((await pre('0171', '1990-01-01')).error, 'invalid_phone');
  ok('precheck explains already-registered, under-18, invalid phone before signup');

  // --- registration OTP --------------------------------------------------------------------------
  await asService(async () => { await rejects(() => q("SELECT * FROM account_guard.otp_issue('01722222222','a',null)"), /otp_disabled/); });

  // --- SMS provider keys + admin OTP switch --------------------------------------------------------
  const otpConfig = async () => (await asAnon(() => q("SELECT public.account_guard_public_config('a') c"))).rows[0].c.otp_required;
  await setFlag('auth.registration_otp_enabled', true); // generic flag page, no keys yet
  assert.equal(await otpConfig(), false);
  await signup('01700000001', { role: 'a' });
  ok('switching the flag ON without SMS keys does not turn OTP on');

  const asAdmin = (cb) => asUser(admin, cb, 'aal2');
  const status = async () => (await asAdmin(() => q('SELECT public.admin_sms_otp_status() s'))).rows[0].s;
  await setFlag('auth.registration_otp_enabled', false);
  await asAdmin(async () => { await rejects(() => q("SELECT public.admin_registration_otp_set(true,'Turn on OTP now')"), /sms_not_ready/); });
  await asUser(live, async () => { await rejects(() => q(`SELECT public.admin_sms_provider_save('twilio','{}','Set keys please')`), /Admin access required/); });
  await asAdmin(async () => { await rejects(() => q(`SELECT public.admin_sms_provider_save('ssl_wireless','{"api_token":"abc","sid":"OPURNOTA"}','Set SSL keys')`), /invalid_keys/); });
  await asAdmin(async () => { await rejects(() => q(`SELECT public.admin_sms_provider_save('nexmo','{}','Set other keys')`), /invalid_provider/); });
  const SECRET = 'sk_live_SUPERSECRET_9f3a7c21';
  const saved = await asAdmin(async () => (await q('SELECT public.admin_sms_provider_save($1,$2,$3) s',
    ['ssl_wireless', JSON.stringify({ api_token: SECRET, sid: 'OPURNOTA' }), 'GK gave SSL Wireless keys'])).rows[0].s);
  assert.equal(saved.configured, true);
  assert.equal(saved.provider, 'ssl_wireless');
  assert.equal(saved.key_hint, '…7c21');
  assert.equal(saved.vault, true);
  assert.equal(saved.otp_active, false);
  assert.ok(!JSON.stringify(saved).includes(SECRET));
  const auditText = JSON.stringify((await q("SELECT * FROM admin_core.audit_log WHERE action LIKE 'account_guard.sms%'")).rows);
  assert.ok(auditText.includes('…7c21') && !auditText.includes(SECRET));
  const row = (await q('SELECT secret_ref, secret_local FROM account_guard.sms_provider')).rows[0];
  assert.equal(row.secret_local, null);
  assert.ok(row.secret_ref);
  assert.ok(!(await q('SELECT secret FROM vault.secrets WHERE id=$1', [row.secret_ref])).rows[0].secret.includes(SECRET), 'stored encrypted');
  ok('admin saves SMS keys into Vault; status and audit show only the last 4 characters');

  for (const run of [asAnon, (cb) => asUser(live, cb), asAdmin]) {
    await run(async () => {
      await rejects(() => q('SELECT public.account_guard_sms_config_service()'), /permission denied/);
      await rejects(() => q('SELECT public.account_guard_sms_test_result_service(true)'), /permission denied/);
      await rejects(() => q('SELECT * FROM account_guard.sms_provider'), /permission denied/);
    });
  }
  const svc = await asService(async () => (await q('SELECT public.account_guard_sms_config_service() c')).rows[0].c);
  assert.deepEqual(svc, { provider: 'ssl_wireless', sender: 'OPURNOTA', keys: { api_token: SECRET } });
  ok('only the Edge Function (service role) can read the keys back, not admin or apps');

  await asAdmin(async () => { await rejects(() => q("SELECT public.admin_registration_otp_set(true,'Turn on OTP now')"), /sms_not_ready/); });
  await asService(() => q('SELECT public.account_guard_sms_test_result_service(false)'));
  await asAdmin(async () => { await rejects(() => q("SELECT public.admin_registration_otp_set(true,'Turn on OTP now')"), /sms_not_ready/); });
  await asService(() => q('SELECT public.account_guard_sms_test_result_service(true)'));
  await asAdmin(async () => { await rejects(() => q("SELECT public.admin_registration_otp_set(true,'no')"), /reason_required/); });
  const on = await asAdmin(async () => (await q("SELECT public.admin_registration_otp_set(true,'Keys tested OK, turn on') s")).rows[0].s);
  assert.equal(on.otp_active, true);
  assert.equal(await otpConfig(), true);
  ok('OTP switch turns ON only after a successful test SMS, with a reason');
  assert.equal((await asAnon(() => q("SELECT public.account_guard_public_config('a') c"))).rows[0].c.otp_required, true);
  await rejects(() => signup('01722222222', { role: 'a' }), /otp_required/);
  ok('OTP switch ON: signup without a verified code is refused (live web included)');

  const issue = (identity, dh = device(9)) => asService(async () => (await q('SELECT * FROM public.account_guard_otp_issue_service($1,$2,$3)', [identity, 'a', dh])).rows[0]);
  const ch = await issue('01722222222');
  assert.match(ch.code, /^\d{6}$/);
  const stored = (await q('SELECT code_hash FROM account_guard.otp_challenges WHERE id=$1', [ch.challenge_id])).rows[0].code_hash;
  assert.notEqual(stored, ch.code);
  assert.ok(!stored.includes(ch.code));
  await asService(async () => { await rejects(() => q("SELECT * FROM account_guard.otp_issue('01722222222','a',null)"), /otp_cooldown/); });
  await asService(async () => { await rejects(() => q("SELECT * FROM account_guard.otp_issue('01811111111','a',null)"), /already_registered/); });
  ok('OTP issued only by service role, stored hashed, with resend cooldown');

  const verify = async (id, code) => (await asAnon(() => q('SELECT public.account_guard_otp_verify($1,$2) r', [id, code]))).rows[0].r;
  const wrong = ch.code === '000000' ? '111111' : '000000';
  const w = await verify(ch.challenge_id, wrong);
  assert.deepEqual(w, { ok: false, error: 'wrong_code', attempts_left: 4 });
  assert.equal((await q('SELECT attempts FROM account_guard.otp_challenges WHERE id=$1', [ch.challenge_id])).rows[0].attempts, 1);
  const good = await verify(ch.challenge_id, ch.code);
  assert.equal(good.ok, true);
  assert.match(good.ticket, /^[0-9a-f]{64}$/);
  assert.equal((await verify(ch.challenge_id, ch.code)).error, 'invalid_challenge');
  ok('wrong code counts an attempt; right code gives a one-time signup ticket');

  await rejects(() => signup('01733333333', { role: 'a', otp_ticket: good.ticket }), /otp_required/);
  const verified = await signup('01722222222', { role: 'a', otp_ticket: good.ticket });
  assert.equal((await meta(verified)).otp_ticket, undefined);
  await rejects(() => signup('01744444444', { role: 'a', otp_ticket: good.ticket }), /otp_required/);
  ok('ticket works only for its own number, only once, and is not kept in metadata');

  const ch2 = await issue('01755555555');
  for (let i = 0; i < 5; i += 1) await verify(ch2.challenge_id, ch2.code === '000000' ? '111111' : '000000');
  assert.equal((await verify(ch2.challenge_id, ch2.code)).error, 'too_many_attempts');
  const ch3 = await issue('01766666666');
  await q("UPDATE account_guard.otp_challenges SET expires_at = now() - interval '1 second' WHERE id=$1", [ch3.challenge_id]);
  assert.equal((await verify(ch3.challenge_id, ch3.code)).error, 'expired');
  ok('OTP locks after 5 wrong tries and expires on time');

  await q("UPDATE account_guard.otp_challenges SET created_at = created_at - interval '2 minutes'");
  for (let i = 0; i < 5; i += 1) {
    await issue('01777777777', device(10));
    await q("UPDATE account_guard.otp_challenges SET created_at = created_at - interval '2 minutes' WHERE identity='01777777777'");
  }
  await asService(async () => { await rejects(() => q('SELECT * FROM account_guard.otp_issue($1,$2,$3)', ['01777777777', 'a', device(10)]), /otp_daily_limit/); });
  ok('per-number daily OTP limit holds');
  const off = await asAdmin(async () => (await q("SELECT public.admin_registration_otp_set(false,'Pause OTP for now') s")).rows[0].s);
  assert.equal(off.otp_active, false);
  await signup('01700000002', { role: 'a' });
  await asAdmin(() => q("SELECT public.admin_registration_otp_set(true,'Back on again')"));
  await asAdmin(() => q("SELECT public.admin_sms_provider_clear('Rotate the provider keys')"));
  assert.equal((await status()).configured, false);
  assert.equal((await q("SELECT enabled FROM growth.feature_flags WHERE key='auth.registration_otp_enabled'")).rows[0].enabled, false);
  assert.equal((await q('SELECT count(*)::int n FROM vault.secrets')).rows[0].n, 0);
  assert.equal(await otpConfig(), false);
  ok('OTP OFF = no code needed; clearing keys deletes the Vault secret and switches OTP OFF');

  // --- duplicate / fake account signals ----------------------------------------------------------
  const d = device(2);
  const g1 = await signup('01788888881', { role: 'a', device_hash: d });
  const g2 = await signup('01788888882', { role: 'b', device_hash: d });
  let flag = (await q("SELECT id, user_ids, status FROM account_guard.review_flags WHERE device_hash=$1", [d])).rows;
  assert.equal(flag.length, 1);
  assert.deepEqual([...flag[0].user_ids].sort(), [g1, g2].sort());
  await asUser(live, () => q('SELECT public.account_guard_record_device($1, $2)', [d, 'android']));
  await asUser(live, () => q('SELECT public.account_guard_record_device($1, $2)', [d, 'android']));
  flag = (await q("SELECT id, user_ids FROM account_guard.review_flags WHERE device_hash=$1 AND status='open'", [d])).rows;
  assert.equal(flag.length, 1);
  assert.equal(flag[0].user_ids.length, 3);
  await asAnon(async () => { await rejects(() => q('SELECT public.account_guard_record_device($1, $2)', [d, 'android']), /permission denied/); });
  await asUser(live, async () => { await rejects(() => q("SELECT public.account_guard_record_device('nothex','android')"), /invalid_device/); });
  ok('accounts sharing one device open one review flag that grows, no auto-ban');

  await asUser(live, async () => { await rejects(() => q("SELECT * FROM public.admin_account_guard_flags('open')"), /Admin access required/); });
  const list = await asUser(admin, async () => (await q("SELECT * FROM public.admin_account_guard_flags('open')")).rows, 'aal2');
  assert.equal(list.length, 1);
  assert.equal(list[0].users.length, 3);
  assert.equal(list[0].device_hash_prefix.length, 10);
  await asUser(admin, async () => { await rejects(() => q("SELECT public.admin_account_guard_resolve($1,'dismissed','no')", [list[0].id]), /reason_required/); }, 'aal2');
  const audits = async () => (await q("SELECT count(*)::int n FROM admin_core.audit_log WHERE action LIKE 'account_guard.%'")).rows[0].n;
  const a0 = await audits();
  await asUser(admin, () => q("SELECT public.admin_account_guard_resolve($1,'dismissed','Family shared phone, checked by call')", [list[0].id]), 'aal2');
  assert.equal(await audits(), a0 + 1);
  await asUser(admin, async () => { await rejects(() => q("SELECT public.admin_account_guard_resolve($1,'confirmed','again reason')", [list[0].id]), /flag_already_resolved/); }, 'aal2');
  ok('admin lists and resolves flags only with a reason, written to the audit log');

  await asUser(admin, async () => { await rejects(() => q(`SELECT public.admin_account_guard_update_settings('{"max_accounts_per_device":1}','no')`), /reason_required/); }, 'aal2');
  await asUser(admin, async () => { await rejects(() => q(`SELECT public.admin_account_guard_update_settings('{"otp_code":1}','Testing unknown key')`), /unknown_setting/); }, 'aal2');
  await asUser(admin, async () => { await rejects(() => q(`SELECT public.admin_account_guard_update_settings('{"otp_expiry_seconds":5}','Testing range')`), /check constraint/); }, 'aal2');
  const s = await asUser(admin, async () => (await q(`SELECT public.admin_account_guard_update_settings('{"block_over_device_limit":true}','Block repeated fake signups') s`)).rows[0].s, 'aal2');
  assert.equal(s.block_over_device_limit, true);
  assert.equal(await audits(), a0 + 2);
  const d3 = device(3);
  await signup('01799999991', { role: 'a', device_hash: d3 });
  assert.equal((await pre('01799999992', '1990-01-01', d3)).error, 'device_limit');
  await rejects(() => signup('01799999992', { role: 'a', device_hash: d3 }), /device_limit/);
  ok('with the admin switch ON, a device over the limit cannot create another account');

  await q('ROLLBACK');
  return checks;
}
