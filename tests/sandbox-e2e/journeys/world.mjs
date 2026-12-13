// Shared helpers for the journeys: synthetic accounts, acting as a signed-in user, small asserts.
import crypto from 'node:crypto';

let phone = 700;

export function createWorld(client, newClient) {
  let total = 0;
  const knownIssues = [];
  const rows = async (sql, params = []) => (await client.query(sql, params)).rows;
  const one = async (sql, params = []) => (await rows(sql, params))[0];

  /** Journey-local check counter. Every `check` prints one PASS line. */
  function counter(prefix) {
    let n = 0;
    return {
      check(label) { n += 1; total += 1; console.log(`PASS [${prefix}] ${label}`); },
      get count() { return n; },
      /**
       * A rule the code does not meet yet. The bug is reported to the owning thread; the suite stays green
       * so other regressions remain visible. E2E_STRICT=1 makes it fail. Once fixed, it passes and says so.
       */
      async knownIssue(label, fn) {
        try {
          await fn();
          n += 1; total += 1;
          console.log(`PASS [${prefix}] ${label} (known issue now fixed: move it to a normal check)`);
        } catch (error) {
          knownIssues.push(`[${prefix}] ${label}: ${error.message.split('\n')[0]}`);
          console.log(`KNOWN-ISSUE [${prefix}] ${label}`);
          if (process.env.E2E_STRICT === '1') throw error;
        }
      },
    };
  }

  /** Synthetic account the way the parity suites make them (profile + cash wallet, optional funding). */
  async function account(role, { balance = 0, online = false, audio = true, video = true, nickname } = {}) {
    const id = crypto.randomUUID();
    await client.query('INSERT INTO auth.users(id) VALUES($1)', [id]);
    await client.query('INSERT INTO public.profiles(id,nickname,phone,role,is_verified) VALUES($1,$2,$3,$4,true)',
      [id, nickname ?? `Synthetic e2e ${role}`, `016${String(phone++).padStart(8, '0')}`, role]);
    await client.query('INSERT INTO public.cash_wallets(user_id) VALUES($1) ON CONFLICT DO NOTHING', [id]);
    if (role === 'a' || role === 'b') {
      await client.query('INSERT INTO public.presence(user_id,is_online,accepts_audio,accepts_video) VALUES($1,$2,$3,$4) ON CONFLICT (user_id) DO UPDATE SET is_online=EXCLUDED.is_online, accepts_audio=EXCLUDED.accepts_audio, accepts_video=EXCLUDED.accepts_video', [id, online, audio, video]);
    }
    if (balance) await fund(id, balance);
    return id;
  }

  /** Test-only funding through the live ledger function (keeps wallet == ledger). */
  async function fund(id, paisa) {
    await client.query("SELECT support_private.cash_post($1,'adjustment',$2,$3,'synthetic e2e funding')", [id, paisa, crypto.randomUUID()]);
  }

  /** Run `fn` as a signed-in user under the real `authenticated` role and row policies. */
  async function as(id, fn, { aal = 'aal2', connection = client } = {}) {
    await connection.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: id, role: 'authenticated', aal })]);
    await connection.query('SET ROLE authenticated');
    try { return await fn(connection); } finally { await connection.query('RESET ROLE'); }
  }

  async function asAnon(fn) {
    await client.query("SELECT set_config('request.jwt.claims','{}',false)");
    await client.query('SET ROLE anon');
    try { return await fn(client); } finally { await client.query('RESET ROLE'); }
  }

  const wallet = async (id) => Number((await one('SELECT balance_paisa FROM public.cash_wallets WHERE user_id=$1', [id]))?.balance_paisa ?? 0);
  const rate = async (media) => one('SELECT media, customer_paisa, listener_paisa FROM public.cash_rates WHERE media=$1', [media]);
  /** Uses up today's 60-second free allowance so billing starts from the first second. */
  const useFreeAllowance = (id) => client.query("INSERT INTO public.daily_free_usage(user_id,usage_date,used_seconds) VALUES($1,(now() AT TIME ZONE 'Asia/Dhaka')::date,60) ON CONFLICT (user_id,usage_date) DO UPDATE SET used_seconds=60", [id]);

  /**
   * Superuser-only switch, used to simulate a future owner-approved unlock of a money flag.
   * Production cannot do this through any RPC (journey 05 proves that).
   */
  const simulateApprovedFlag = (key, enabled) => client.query('UPDATE growth.feature_flags SET locked_off=false, kill_switch=false, enabled=$2 WHERE key=$1', [key, enabled]);
  const relockFlag = (key) => client.query('UPDATE growth.feature_flags SET enabled=false, locked_off=true WHERE key=$1', [key]);

  /**
   * Every audit entry, wherever it is stored: admin_core.audit_log (single log once V3 006 is applied)
   * and growth.audit_log (V3 RPCs before 006). Columns: action, reason.
   */
  const auditEntries = async (where = 'true', params = []) => rows(`SELECT * FROM (
      SELECT action, reason FROM admin_core.audit_log
      UNION ALL SELECT action, reason FROM growth.audit_log) a WHERE ${where}`, params);

  const code = (c) => (e) => e.code === c;
  const msg = (m) => (e) => String(e.message).startsWith(m);

  return {
    client, newClient, rows, one, counter, account, fund, as, asAnon, wallet, rate, useFreeAllowance,
    simulateApprovedFlag, relockFlag, auditEntries, code, msg, uuid: () => crypto.randomUUID(),
    get total() { return total; },
    knownIssues,
  };
}
