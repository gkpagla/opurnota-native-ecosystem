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
    label: "SSL Wireless (বাংলাদেশ)",
    note: "বাংলাদেশের গেটওয়ে. ISMS Plus প্যানেল থেকে এপিআই টোকেন আর অনুমোদিত প্রেরকের পরিচিতি (SID).",
    fields: [
      { key: 'api_token', label: "এপিআই টোকেন", secret: true, placeholder: "ISMS Plus এপিআই টোকেন" },
      { key: 'sid', label: "প্রেরকের পরিচিতি (SID)", secret: false, placeholder: 'OPURNOTA' },
    ],
  },
  bulksmsbd: {
    label: "BulkSMSBD (বাংলাদেশ)",
    note: "বাংলাদেশের গেটওয়ে. bulksmsbd.net প্যানেল থেকে এপিআই কী আর প্রেরকের পরিচিতি.",
    fields: [
      { key: 'api_key', label: "এপিআই কী", secret: true, placeholder: "এপিআই কী" },
      { key: 'senderid', label: "প্রেরকের পরিচিতি", secret: false, placeholder: '8809…' },
    ],
  },
  twilio: {
    label: "Twilio (আন্তর্জাতিক + BD)",
    note: "Bidesh-er নম্বরেও এসএমএস যায়. Console থেকে অ্যাকাউন্ট SID, যাচাই টোকেন আর প্রেরকের নম্বর.",
    fields: [
      { key: 'account_sid', label: "অ্যাকাউন্ট SID", secret: true, placeholder: 'AC…' },
      { key: 'auth_token', label: "যাচাই টোকেন", secret: true, placeholder: "যাচাই টোকেন" },
      { key: 'from', label: "প্রেরকের নম্বর", secret: false, placeholder: '+1…' },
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
    if (loadError) { setMessage({ tone: 'danger', text: "অবস্থা লোড হয়নি." }); return; }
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
      setError(m.includes('sms_not_ready') ? 'আগে কী সংরক্ষণ করে পরীক্ষামূলক এসএমএস সফল করুন, তারপর চালু করুন।'
        : m.includes('invalid_keys') || m.includes('invalid_sender') ? "কী বা প্রেরকের পরিচিতি ঠিক নেই. আবার যাচাই করুন."
        : "সংরক্ষণ হয়নি. কারণ (kompokkhe 5 অক্ষর) দিন.");
      return;
    }
    // Keys leave the browser memory as soon as they are saved.
    if (pending.kind === 'save') setKeys({});
    setMessage({ tone: 'ok', text: pending.kind === 'save' ? 'কী সংরক্ষিত হয়েছে। এখন পরীক্ষামূলক এসএমএস পাঠান।'
      : pending.kind === 'clear' ? 'কী মুছে ফেলা হয়েছে, ওটিপি বন্ধ।'
      : pending.enabled ? 'নিবন্ধনের ওটিপি চালু।' : 'নিবন্ধনের ওটিপি বন্ধ। ব্যবহারকারীদের আর ওটিপি লাগবে না।' });
    setPending(null);
    await load();
  }

  async function sendTest() {
    setMessage(null);
    setBusy(true);
    const { error: testError } = await getSupabase().functions.invoke('registration-otp', { body: { action: 'test', to: testTo.trim() } });
    setBusy(false);
    setMessage(testError
      ? { tone: 'danger', text: "পরীক্ষামূলক এসএমএস যায়নি. কী, প্রেরকের পরিচিতি আর নম্বর (+880… format) check করুন." }
      : { tone: 'ok', text: "পরীক্ষামূলক এসএমএস গেছে. এখন ওটিপি চালু করতে paren." });
    await load();
  }

  if (missing) {
    return (
      <div className="space-y-4">
        <PageHeader title="এসএমএস ওটিপি" />
        <Notice tone="warn">সার্ভারে অ্যাকাউন্ট guard মাইগ্রেশন (20261216000000_account_guard.sql) এখনও লাগানো হয়নি.</Notice>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="এসএমএস ওটিপি" description="নিবন্ধনের সময় এসএমএস কোড দিয়ে ফোন নম্বর যাচাই। প্রাথমিকভাবে বন্ধ থাকে।" />
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {status === null ? <p role="status" className="text-sm text-ink-soft">লোড হচ্ছে…</p> : (
        <>
          <Card className="border-primary/40">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold">নিবন্ধনের ওটিপি</h2>
                <p className="mt-1 text-sm text-ink-soft">বন্ধ থাকলে কোনো ব্যবহারকারীর ওটিপি লাগবে না. চালু করতে আগে নিচে কী সংরক্ষণ করে পরীক্ষামূলক এসএমএস সফল হতে হবে.</p>
              </div>
              <div className="flex items-center gap-3">
                <Badge tone={status.otp_active ? 'ok' : 'neutral'}>{status.otp_active ? "চালু" : "বন্ধ"}</Badge>
                <Switch label="নিবন্ধনের ওটিপি" checked={status.otp_switch_on}
                  disabled={busy || (!status.otp_switch_on && status.last_test_ok !== true)}
                  onChange={(next) => setPending({ kind: 'switch', enabled: next })} />
              </div>
            </div>
            <Notice tone="warn" title="লাইভ ওয়েবসাইট">
              ওটিপি চালু করলে লাইভ ওয়েবসাইট-er নিবন্ধন-o আটকে যাবে, যতক্ষণ না ওয়েবসাইট-এ ওটিপি step add হয়. লাইভ সার্ভারে লাগালে আগে ওয়েবসাইট update করতে হবে.
            </Notice>
          </Card>

          <Card>
            <h2 className="text-base font-bold">এসএমএস সেবাদাতা কী</h2>
            {status.configured ? (
              <p className="mt-1 text-sm">
                সংরক্ষণ করা আছে: <strong>{PROVIDERS[status.provider as Provider]?.label}</strong>, Sender <code>{status.sender}</code>, কী <code>{status.key_hint}</code>
                {' · '}পরীক্ষা: {status.last_test_ok === true ? <Badge tone="ok">সফল</Badge> : status.last_test_ok === false ? <Badge tone="danger">ব্যর্থ</Badge> : <Badge tone="warn">হয়নি</Badge>}
              </p>
            ) : <p className="mt-1 text-sm text-ink-soft">কোনো কী সংরক্ষণ করা নেই.</p>}
            <p className="mt-1 text-xs text-ink-soft">
              কী {status.vault ? "Supabase Vault-এ encrypted" : "সার্ভারে"} থাকে. সংরক্ষণের পর আর kokhono দেখানো হবে না, শুধু শেষ ৪ অক্ষর. নতুন কী দিলে পুরোনো-তা বদলে যাবে.
            </p>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Field label="সেবাদাতা" hint={PROVIDERS[provider].note}>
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
              <Button disabled={busy || !keysComplete} onClick={() => setPending({ kind: 'save' })}>কী সংরক্ষণ করুন</Button>
              {status.configured && <Button variant="danger" disabled={busy} onClick={() => setPending({ kind: 'clear' })}>কী মুছে ফেলুন</Button>}
            </div>
          </Card>

          {status.configured && (
            <Card>
              <h2 className="text-base font-bold">পরীক্ষামূলক এসএমএস</h2>
              <p className="mt-1 text-sm text-ink-soft">নিজের নম্বরে একটি পরীক্ষামূলক এসএমএস পাঠান. সফল হলে ওটিপি চালু করা যাবে.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Input className="max-w-xs" placeholder="+8801712345678" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
                <Button variant="secondary" disabled={busy || !/^\+[1-9]\d{7,14}$/.test(testTo.trim())} onClick={() => void sendTest()}>পরীক্ষামূলক এসএমএস পাঠান</Button>
              </div>
            </Card>
          )}
        </>
      )}

      <ReasonDialog
        open={pending !== null}
        title={pending?.kind === 'save' ? "এসএমএস কী সংরক্ষণ" : pending?.kind === 'clear' ? "এসএমএস কী মুছে fela" : pending?.enabled ? "নিবন্ধনের ওটিপি চালু" : "নিবন্ধনের ওটিপি বন্ধ"}
        summary={pending?.kind === 'save' ? `${PROVIDERS[provider].label}-এর কী সংরক্ষিত হবে (নিরীক্ষা লগে কী থাকবে না)।`
          : pending?.kind === 'clear' ? 'কী মুছে যাবে এবং ওটিপি সঙ্গে সঙ্গে বন্ধ হবে।'
          : pending?.enabled ? 'নতুন নিবন্ধনে এসএমএস কোড লাগবে। লাইভে চালু থাকলে ওয়েবসাইটেও লাগবে।' : 'আর কোনো ব্যবহারকারীর ওটিপি লাগবে না।'}
        confirmLabel="নিশ্চিত করুন"
        danger={pending?.kind === 'clear'}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </div>
  );
}
