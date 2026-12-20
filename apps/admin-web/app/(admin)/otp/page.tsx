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
    label: "SSL Wireless (Bangladesh)",
    note: "Bangladesh gateway. API token and approved sender ID (SID) from the ISMS Plus panel.",
    fields: [
      { key: 'api_token', label: "API token", secret: true, placeholder: "ISMS Plus API token" },
      { key: 'sid', label: "Sender ID (SID)", secret: false, placeholder: 'OPURNOTA' },
    ],
  },
  bulksmsbd: {
    label: "BulkSMSBD (Bangladesh)",
    note: "Bangladesh gateway. API key and sender ID from the bulksmsbd.net panel.",
    fields: [
      { key: 'api_key', label: "API key", secret: true, placeholder: "API key" },
      { key: 'senderid', label: "Sender ID", secret: false, placeholder: '8809…' },
    ],
  },
  twilio: {
    label: "Twilio (international + BD)",
    note: "SMS also goes to foreign numbers. Account SID, verify token and sender number from the console.",
    fields: [
      { key: 'account_sid', label: "Account SID", secret: true, placeholder: 'AC…' },
      { key: 'auth_token', label: "Verify token", secret: true, placeholder: "Verify token" },
      { key: 'from', label: "Sender number", secret: false, placeholder: '+1…' },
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
    if (loadError) { setMessage({ tone: 'danger', text: "Status not loaded." }); return; }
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
      setError(m.includes('sms_not_ready') ? 'First save the key and make a test SMS succeed, then turn on.'
        : m.includes('invalid_keys') || m.includes('invalid_sender') ? "The key or sender ID is wrong. Verify again."
        : "Not saved. Provide a reason (at least 5 characters).");
      return;
    }
    // Keys leave the browser memory as soon as they are saved.
    if (pending.kind === 'save') setKeys({});
    setMessage({ tone: 'ok', text: pending.kind === 'save' ? 'Key saved. Now send a test SMS.'
      : pending.kind === 'clear' ? 'Key deleted, OTP off.'
      : pending.enabled ? 'Registration OTP on.' : 'Registration OTP is off. Users no longer need an OTP.' });
    setPending(null);
    await load();
  }

  async function sendTest() {
    setMessage(null);
    setBusy(true);
    const { error: testError } = await getSupabase().functions.invoke('registration-otp', { body: { action: 'test', to: testTo.trim() } });
    setBusy(false);
    setMessage(testError
      ? { tone: 'danger', text: "Test SMS failed. Check the key, sender ID and number (+880… format)." }
      : { tone: 'ok', text: "Test SMS sent. You can now enable OTP." });
    await load();
  }

  if (missing) {
    return (
      <div className="space-y-4">
        <PageHeader title="SMS OTP" />
        <Notice tone="warn">The server’s account guard migration (20261216000000_account_guard.sql) has not been applied yet.</Notice>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="SMS OTP" description="Verify the phone number with an SMS code at registration. Off by default." />
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {status === null ? <p role="status" className="text-sm text-ink-soft">Loading…</p> : (
        <>
          <Card className="border-primary/40">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold">Registration OTP</h2>
                <p className="mt-1 text-sm text-ink-soft">When off, no user needs an OTP. To turn on, save the key below and a test SMS must succeed first.</p>
              </div>
              <div className="flex items-center gap-3">
                <Badge tone={status.otp_active ? 'ok' : 'neutral'}>{status.otp_active ? "On" : "Off"}</Badge>
                <Switch label="Registration OTP" checked={status.otp_switch_on}
                  disabled={busy || (!status.otp_switch_on && status.last_test_ok !== true)}
                  onChange={(next) => setPending({ kind: 'switch', enabled: next })} />
              </div>
            </div>
            <Notice tone="warn" title="Live website">
              Turning on OTP will block registration on the live website until an OTP step is added to the website. Update the website before applying this on the live server.
            </Notice>
          </Card>

          <Card>
            <h2 className="text-base font-bold">SMS provider key</h2>
            {status.configured ? (
              <p className="mt-1 text-sm">
                Saved: <strong>{PROVIDERS[status.provider as Provider]?.label}</strong>, Sender <code>{status.sender}</code>, key <code>{status.key_hint}</code>
                {' · '}Test: {status.last_test_ok === true ? <Badge tone="ok">Success</Badge> : status.last_test_ok === false ? <Badge tone="danger">Failed</Badge> : <Badge tone="warn">did not</Badge>}
              </p>
            ) : <p className="mt-1 text-sm text-ink-soft">No key is saved.</p>}
            <p className="mt-1 text-xs text-ink-soft">
              Key {status.vault ? "Encrypted in Supabase Vault" : "On the server"} stays. After saving it is never shown again, only the last 4 characters. A new key replaces the old one.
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
              <Button disabled={busy || !keysComplete} onClick={() => setPending({ kind: 'save' })}>Save key</Button>
              {status.configured && <Button variant="danger" disabled={busy} onClick={() => setPending({ kind: 'clear' })}>Delete key</Button>}
            </div>
          </Card>

          {status.configured && (
            <Card>
              <h2 className="text-base font-bold">Test SMS</h2>
              <p className="mt-1 text-sm text-ink-soft">Send a test SMS to your own number. OTP can be enabled once it succeeds.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Input className="max-w-xs" placeholder="+8801712345678" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
                <Button variant="secondary" disabled={busy || !/^\+[1-9]\d{7,14}$/.test(testTo.trim())} onClick={() => void sendTest()}>Send test SMS</Button>
              </div>
            </Card>
          )}
        </>
      )}

      <ReasonDialog
        reasons={pending?.kind === "save" ? ["এসএমএস সেবার সেটিংস আপডেট", "নতুন এসএমএস সেবা যুক্ত করা হচ্ছে"] : pending?.kind === "clear" ? ["এসএমএস সেবা বন্ধ করা হচ্ছে", "পুরোনো সেটিংস সরানো হচ্ছে"] : ["নিবন্ধন নীতি পরিবর্তন", "এসএমএস সেবার অবস্থা অনুযায়ী"]}
        open={pending !== null}
        title={pending?.kind === 'save' ? "Save SMS key" : pending?.kind === 'clear' ? "SMS key deleted" : pending?.enabled ? "Registration OTP on" : "Registration OTP off"}
        summary={pending?.kind === 'save' ? `${PROVIDERS[provider].label}’s key will be saved (the key will not appear in the audit log).`
          : pending?.kind === 'clear' ? 'Key will be deleted and OTP turned off immediately.'
          : pending?.enabled ? 'New registrations will need an SMS code. If on in live, the website will need it too.' : 'No user will need an OTP anymore.'}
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
