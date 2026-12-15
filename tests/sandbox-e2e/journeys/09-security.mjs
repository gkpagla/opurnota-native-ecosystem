// Journey 9: fixes from the 2026-12-15 security review (docs/security/2026-12-15-payout-auth-review.md).
// OTP SMS pumping cap, and server-side staff permissions on the live admin money/rate RPCs.
import assert from 'node:assert/strict';

export default async function security(w) {
  const { client, one, msg } = w;
  const t = w.counter('security');

  // OTP hourly caps ------------------------------------------------------------------------------
  const flagBefore = await one("SELECT enabled, locked_off, kill_switch FROM growth.feature_flags WHERE key='auth.registration_otp_enabled'");
  const intlBefore = await one("SELECT enabled, locked_off, kill_switch FROM growth.feature_flags WHERE key='auth.international_phone_enabled'");
  const settingsBefore = await one('SELECT otp_max_global_hour, otp_max_intl_hour FROM account_guard.settings');
  await client.query("UPDATE growth.feature_flags SET enabled=true, locked_off=false, kill_switch=false WHERE key='auth.registration_otp_enabled'");
  await client.query("INSERT INTO account_guard.sms_provider(provider,sender,secret_local,key_hint,configured_by,last_test_ok) VALUES ('bulksmsbd','e2e','{}','e2e!',gen_random_uuid(),true)");
  await client.query('DELETE FROM account_guard.otp_challenges');
  await client.query('UPDATE account_guard.settings SET otp_max_global_hour=10, otp_max_intl_hour=0');
  const issue = (identity) => client.query("SELECT * FROM public.account_guard_otp_issue_service($1,'a',NULL)", [identity]);
  for (let i = 0; i < 10; i += 1) await issue(`0171${String(9000000 + i)}`);
  await assert.rejects(() => issue('01719999999'), msg('otp_busy'));
  t.check('registration codes stop at the hourly cap, so rotating phone numbers cannot run up the SMS bill');
  await client.query('DELETE FROM account_guard.otp_challenges');
  await client.query("UPDATE growth.feature_flags SET enabled=true, locked_off=false, kill_switch=false WHERE key='auth.international_phone_enabled'");
  await assert.rejects(() => issue('00447700900123'), msg('otp_busy'));
  await issue('01719999999');
  t.check('international codes have their own (lower) hourly cap; Bangladesh numbers still work');
  await client.query('DELETE FROM account_guard.otp_challenges');
  await client.query('DELETE FROM account_guard.sms_provider');
  await client.query('UPDATE account_guard.settings SET otp_max_global_hour=$1, otp_max_intl_hour=$2', [settingsBefore.otp_max_global_hour, settingsBefore.otp_max_intl_hour]);
  for (const [key, before] of [['auth.registration_otp_enabled', flagBefore], ['auth.international_phone_enabled', intlBefore]]) {
    await client.query('UPDATE growth.feature_flags SET enabled=$2, locked_off=$3, kill_switch=$4 WHERE key=$1', [key, before.enabled, before.locked_off, before.kill_switch]);
  }

  return t.count;
}
