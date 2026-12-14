'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { getSupabase, isMissingFunction } from '@/src/lib/supabase';
import { Badge, Button, Card, Field, Input, Notice, PageHeader, Select, Switch } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

type Provider = 'ssl_wireless' | 'bulksmsbd' | 'twilio';

/** public.admin_sms_otp_status(): never contains a key, only the last 4 characters. */
interface Status {
  provider: Provider | null;
  sender: string | null;
  key_hint: string | null;
  configured: boolean;
  configured_at: string | null;
  last_test_at: string | null;
  last_test_ok: boolean | null;
  otp_switch_on: boolean;
  otp_active: boolean;
  vault: boolean;
}

const PROVIDERS: Record<Provider, { label: string; note: string; fields: Array<{ key: string; label: string; secret: boolean; placeholder: string }> }> = {
  ssl_wireless: {
    label: 'SSL Wireless (Bangladesh)',
    note: 'BD gateway. ISMS Plus panel theke API token ar approved Sender ID (SID).',
    fields: [
      { key: 'api_token', label: 'API token', secret: true, placeholder: 'ISMS Plus API token' },
      { key: 'sid', label: 'Sender ID (SID)', secret: false, placeholder: 'OPURNOTA' },
    ],
  },
  bulksmsbd: {
    label: 'BulkSMSBD (Bangladesh)',
    note: 'BD gateway. bulksmsbd.net panel theke API key ar Sender ID.',
    fields: [
      { key: 'api_key', label: 'API key', secret: true, placeholder: 'API key' },
      { key: 'senderid', label: 'Sender ID', secret: false, placeholder: '8809…' },
    ],
  },
  twilio: {
    label: 'Twilio (international + BD)',
    note: 'Bidesh-er number-eo SMS jay. Console theke Account SID, Auth token ar From number.',
    fields: [
      { key: 'account_sid', label: 'Account SID', secret: true, placeholder: 'AC…' },
      { key: 'auth_token', label: 'Auth token', secret: true, placeholder: 'Auth token' },
      { key: 'from', label: 'From number', secret: false, placeholder: '+1…' },
    ],
  },
};

type Pending =
  | { kind: 'save' }
  | { kind: 'clear' }
  | { kind: 'switch'; enabled: boolean };

export default function OtpPage() {
  return (
    <RequirePermission permission="settings.manage">
      <Otp />
    </RequirePermission>
  );
}

function Otp() {
  const [status, setStatus] = useState<Status | null>(null);
  const [missing, setMissing] = useState(false);
  const [provider, setProvider] = useState<Provider>('ssl_wireless');
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [testTo, setTestTo] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data, error: loadError } = await getSupabase().rpc('admin_sms_otp_status');
    if (isMissingFunction(loadError)) { setMissing(true); return; }
    if (loadError) { setMessage({ tone: 'danger', text: 'Status load hoyni.' }); return; }
    const next = data as Status;
    setStatus(next);
    if (next.provider) setProvider(next.provider);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const fields = PROVIDERS[provider].fields;
  const keysComplete = fields.every((f) => (keys[f.key] ?? '').trim().length >= (f.secret ? 6 : 1));

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true);
    setError('');
    const supabase = getSupabase();
    const result = pending.kind === 'save'
      ? await supabase.rpc('admin_sms_provider_save', { p_provider: provider, p_keys: keys, p_reason: reason })
      : pending.kind === 'clear'
        ? await supabase.rpc('admin_sms_provider_clear', { p_reason: reason })
        : await supabase.rpc('admin_registration_otp_set', { p_enabled: pending.enabled, p_reason: reason });
    setBusy(false);
    if (result.error) {
      const m = result.error.message;
      setError(m.includes('sms_not_ready') ? 'Age key save kore test SMS safol korun, tarpor ON korun.'
        : m.includes('invalid_keys') || m.includes('invalid_sender') ? 'Key ba Sender ID thik nei. Abar check korun.'
        : 'Save hoyni. Karon (kompokkhe 5 character) din.');
      return;
    }
    // Keys leave the browser memory as soon as they are saved.
    if (pending.kind === 'save') setKeys({});
    setMessage({ tone: 'ok', text: pending.kind === 'save' ? 'Key save hoyeche. Ekhon test SMS pathan.'
      : pending.kind === 'clear' ? 'Key muche fela hoyeche, OTP bondho.'
      : pending.enabled ? 'Registration OTP chalu.' : 'Registration OTP bondho. User-der ar OTP lagbe na.' });
    setPending(null);
    await load();
  }

  async function sendTest() {
    setMessage(null);
    setBusy(true);
    const { error: testError } = await getSupabase().functions.invoke('registration-otp', { body: { action: 'test', to: testTo.trim() } });
    setBusy(false);
    setMessage(testError
      ? { tone: 'danger', text: 'Test SMS jayni. Key, Sender ID ar number (+880… format) check korun.' }
      : { tone: 'ok', text: 'Test SMS gechhe. Ekhon OTP ON korte paren.' });
    await load();
  }

  if (missing) {
    return (
      <div className="space-y-4">
        <PageHeader title="SMS OTP" />
        <Notice tone="warn">Server-e account guard migration (20261216000000_account_guard.sql) ekhono lagano hoyni.</Notice>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="SMS OTP" description="Registration-er somoy phone number SMS code diye jachai. Default OFF." />
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {status === null ? <p role="status" className="text-sm text-ink-soft">Load hocche…</p> : (
        <>
          <Card className="border-primary/40">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold">Registration OTP</h2>
                <p className="mt-1 text-sm text-ink-soft">OFF thakle kono user-er OTP lagbe na. ON korte age niche key save kore test SMS safol hote hobe.</p>
              </div>
              <div className="flex items-center gap-3">
                <Badge tone={status.otp_active ? 'ok' : 'neutral'}>{status.otp_active ? 'Chalu' : 'Bondho'}</Badge>
                <Switch label="Registration OTP" checked={status.otp_switch_on}
                  disabled={busy || (!status.otp_switch_on && status.last_test_ok !== true)}
                  onChange={(next) => setPending({ kind: 'switch', enabled: next })} />
              </div>
            </div>
            <Notice tone="warn" title="Live website">
              OTP ON korle live website-er registration-o atke jabe, jotokkhon na website-e OTP step add hoy. Live server-e lagale age website update korte hobe.
            </Notice>
          </Card>

          <Card>
            <h2 className="text-base font-bold">SMS provider key</h2>
            {status.configured ? (
              <p className="mt-1 text-sm">
                Save kora ache: <strong>{PROVIDERS[status.provider as Provider]?.label}</strong>, Sender <code>{status.sender}</code>, key <code>{status.key_hint}</code>
                {' · '}Test: {status.last_test_ok === true ? <Badge tone="ok">Safol</Badge> : status.last_test_ok === false ? <Badge tone="danger">Byartho</Badge> : <Badge tone="warn">Hoyni</Badge>}
              </p>
            ) : <p className="mt-1 text-sm text-ink-soft">Kono key save kora nei.</p>}
            <p className="mt-1 text-xs text-ink-soft">
              Key {status.vault ? 'Supabase Vault-e encrypted' : 'server-e'} thake. Save korar por ar kokhono dekhano hobe na, shudhu shesh 4 character. Notun key dile purono-ta bodle jabe.
            </p>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Field label="Provider" hint={PROVIDERS[provider].note}>
                <Select value={provider} onChange={(e) => { setProvider(e.target.value as Provider); setKeys({}); }}>
                  {(Object.keys(PROVIDERS) as Provider[]).map((p) => <option key={p} value={p}>{PROVIDERS[p].label}</option>)}
                </Select>
              </Field>
              {fields.map((f) => (
                <Field key={f.key} label={f.label}>
                  <Input type={f.secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} placeholder={f.placeholder}
                    value={keys[f.key] ?? ''} onChange={(e) => setKeys((k) => ({ ...k, [f.key]: e.target.value }))} />
                </Field>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button disabled={busy || !keysComplete} onClick={() => setPending({ kind: 'save' })}>Key save korun</Button>
              {status.configured && <Button variant="danger" disabled={busy} onClick={() => setPending({ kind: 'clear' })}>Key muche felun</Button>}
            </div>
          </Card>

          {status.configured && (
            <Card>
              <h2 className="text-base font-bold">Test SMS</h2>
              <p className="mt-1 text-sm text-ink-soft">Nijer number-e ekta test SMS pathan. Safol hole OTP ON kora jabe.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Input className="max-w-xs" placeholder="+8801712345678" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
                <Button variant="secondary" disabled={busy || !/^\+[1-9]\d{7,14}$/.test(testTo.trim())} onClick={() => void sendTest()}>Test SMS pathan</Button>
              </div>
            </Card>
          )}
        </>
      )}

      <ReasonDialog
        open={pending !== null}
        title={pending?.kind === 'save' ? 'SMS key save' : pending?.kind === 'clear' ? 'SMS key muche fela' : pending?.enabled ? 'Registration OTP ON' : 'Registration OTP OFF'}
        summary={pending?.kind === 'save' ? `${PROVIDERS[provider].label}-er key save hobe (audit log-e key thakbe na).`
          : pending?.kind === 'clear' ? 'Key muche jabe ar OTP sathe sathe bondho hobe.'
          : pending?.enabled ? 'Notun registration-e SMS code lagbe (live website-o, jodi live-e lagano thake).' : 'Ar kono user-er OTP lagbe na.'}
        confirmLabel="Confirm"
        danger={pending?.kind === 'clear'}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </div>
  );
}
