// Journey 1: a Guest and a Listener register, see the policies, confirm 18+, and give consent.
// Covers: live handle_new_user signup, role escalation guard, blocked accounts, V3 policy versions,
// the 7-day consent timing (D10) and the runtime config terms version.
import assert from 'node:assert/strict';

export default async function registrationAndConsent(w) {
  const { client, rows, one, as, asAnon, account, code, msg } = w;
  const t = w.counter('registration');

  // Supabase runs public.handle_new_user from an auth.users trigger. The schema reference only has
  // public/private schemas, so the sandbox attaches the same live function here.
  await client.query('CREATE TRIGGER e2e_on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW WHEN (NEW.raw_user_meta_data ? \'e2e_signup\') EXECUTE FUNCTION public.handle_new_user()');
  const signup = async (meta) => {
    const id = w.uuid();
    await client.query('INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES($1,$2,$3)', [id, `${id.slice(0, 8)}@synthetic.invalid`, { e2e_signup: true, ...meta }]);
    return id;
  };

  const guest = await signup({ role: 'a', nickname: 'Synthetic guest', phone: '01610000001' });
  const listener = await signup({ role: 'b', nickname: 'Synthetic listener', phone: '+447700900001' });
  const sneaky = await signup({ role: 'admin', nickname: 'Wants admin', phone: '01610000002' });
  const roles = Object.fromEntries((await rows('SELECT id, role FROM public.profiles WHERE id = ANY($1)', [[guest, listener, sneaky]])).map((r) => [r.id, r.role]));
  assert.equal(roles[guest], 'a'); assert.equal(roles[listener], 'b');
  t.check('signup creates a Guest (role a) and a Listener (role b) profile');
  assert.equal(roles[sneaky], 'a');
  t.check('signup asking for role admin is created as a Guest');
  assert.equal((await one('SELECT phone FROM public.profiles WHERE id=$1', [listener])).phone, '+447700900001');
  t.check('international phone number is stored as entered');
  const presence = await one('SELECT is_online FROM public.presence WHERE user_id=$1', [listener]);
  assert.equal(presence.is_online, false);
  t.check('new listener starts offline');

  await as(guest, async (c) => {
    await assert.rejects(() => c.query("UPDATE public.profiles SET role='admin' WHERE id=$1", [guest]));
  });
  assert.equal((await one('SELECT role FROM public.profiles WHERE id=$1', [guest])).role, 'a');
  t.check('a signed-in Guest cannot make itself admin');

  await asAnon(async (c) => {
    await assert.rejects(() => c.query('SELECT * FROM public.v3_current_policies()'), code('42501'));
    await assert.rejects(() => c.query('SELECT id FROM public.profiles'), code('42501'));
  });
  t.check('signed-out visitor cannot read profiles or the consent API');

  // --- Policies and 18+ consent -------------------------------------------------------------------
  const policies = await as(guest, (c) => c.query('SELECT doc, version, accepted FROM public.v3_current_policies()').then((r) => r.rows));
  assert.deepEqual(policies, [{ doc: 'community', version: 1, accepted: false }]);
  t.check('Guest sees the published community policy, not yet accepted');

  await as(guest, (c) => assert.rejects(() => c.query("SELECT public.v3_accept_policy('community',1,false)"), msg('age_18_required')));
  t.check('consent without the 18+ confirmation is refused');
  await as(guest, (c) => assert.rejects(() => c.query("SELECT public.v3_accept_policy('terms',1,true)"), msg('unknown_policy')));
  t.check('consent to an unpublished document is refused');
  await as(guest, async (c) => {
    await c.query("SELECT public.v3_accept_policy('community',1,true)");
    await c.query("SELECT public.v3_accept_policy('community',1,true)");
  });
  assert.equal(Number((await one('SELECT count(*) FROM growth.policy_consents WHERE user_id=$1', [guest])).count), 1);
  assert.deepEqual(await as(guest, (c) => c.query('SELECT doc, accepted FROM public.v3_current_policies()').then((r) => r.rows)), [{ doc: 'community', accepted: true }]);
  t.check('18+ consent is stored once (repeat tap is harmless)');

  // Admin publishes new Terms (text is a placeholder; real text comes from GK's lawyer-reviewed copy).
  const admin = await account('admin');
  await as(guest, (c) => assert.rejects(() => c.query("SELECT public.v3_admin_save_policy('terms','t','synthetic body',NULL,'guest tries')"), code('42501')));
  t.check('Guest cannot draft a policy');
  await as(admin, (c) => assert.rejects(() => c.query("SELECT public.v3_admin_save_policy('terms','t','synthetic body',NULL,'')"), msg('reason_required')));
  t.check('Admin must give a reason to draft a policy');
  const termsVersion = await as(admin, async (c) => {
    const v = (await c.query("SELECT public.v3_admin_save_policy('terms','শর্তাবলি (synthetic)','synthetic terms body',ARRAY['a','b'],'e2e terms draft') v")).rows[0].v;
    assert.equal((await c.query('SELECT public.app_runtime_config() c')).rows[0].c.termsVersion, null);
    await c.query("SELECT public.v3_admin_publish_policy('terms',$1,'e2e terms publish after review')", [v]);
    return v;
  });
  const runtime = await asAnon((c) => c.query('SELECT public.app_runtime_config() c').then((r) => r.rows[0].c));
  assert.equal(runtime.termsVersion, termsVersion);
  t.check('draft terms stay hidden; after publish the app runtime config shows the new terms version');

  // Consent gate (flag is not money-locked; admin can switch it on with a reason).
  assert.deepEqual(await as(guest, (c) => c.query('SELECT * FROM public.v3_consent_required()').then((r) => r.rows)), []);
  t.check('consent gate flag OFF: nobody is forced to accept yet');
  await as(admin, (c) => c.query("SELECT public.v3_admin_set_feature_flag('policy.consent_gate',true,'e2e consent gate on')"));
  assert.deepEqual(await as(guest, (c) => c.query('SELECT doc FROM public.v3_consent_required()').then((r) => r.rows)), []);
  t.check('consent gate ON: during the first 7 days the new terms are notice-only (D10)');
  await client.query("UPDATE growth.policy_documents SET published_at = now() - interval '8 days' WHERE doc='terms' AND version=$1", [termsVersion]);
  assert.deepEqual(await as(guest, (c) => c.query('SELECT doc, version FROM public.v3_consent_required()').then((r) => r.rows)), [{ doc: 'terms', version: termsVersion }]);
  t.check('after 7 days the Guest must accept the new terms');
  await as(guest, (c) => c.query("SELECT public.v3_accept_policy('terms',$1,true)", [termsVersion]));
  assert.deepEqual(await as(guest, (c) => c.query('SELECT doc FROM public.v3_consent_required()').then((r) => r.rows)), []);
  t.check('after accepting, the Guest is no longer blocked by the gate');
  assert.equal((await as(listener, (c) => c.query('SELECT doc FROM public.v3_consent_required()'))).rows.length, 1);
  t.check('the Listener still has to accept separately');
  await as(admin, (c) => c.query("SELECT public.v3_admin_set_feature_flag('policy.consent_gate',false,'e2e consent gate back off')"));

  // Blocked account: the V3 API refuses it.
  await client.query("INSERT INTO public.support_threads(user_id,nickname,blocked) VALUES($1,'blocked synthetic',true) ON CONFLICT (user_id) DO UPDATE SET blocked=true", [sneaky]);
  await as(sneaky, (c) => assert.rejects(() => c.query('SELECT * FROM public.v3_current_policies()'), msg('account_blocked')));
  t.check('a blocked account cannot use the app API');

  await client.query('DROP TRIGGER e2e_on_auth_user_created ON auth.users');
  return t.count;
}
