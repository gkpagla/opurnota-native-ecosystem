'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { FoundationNotice } from '@/src/components/FoundationNotice';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime } from '@/src/lib/format';
import { loadRuntimeConfig, type MaintenanceSetting, type TermsVersionSetting } from '@/src/lib/runtime-config';
import { getSupabase } from '@/src/lib/supabase';
import { Badge, Button, Card, Field, Input, Notice, PageHeader, Switch, Textarea } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

type Pending =
  | { key: 'maintenance'; value: MaintenanceSetting }
  | { key: 'terms_version'; value: TermsVersionSetting };

const DEFAULT_MAINTENANCE: MaintenanceSetting = { enabled: false, roles: ['a', 'b'], message: '' };
const DEFAULT_TERMS: TermsVersionSetting = { version: '', effective_at: null };

export default function MaintenancePage() {
  return (
    <RequirePermission permission="settings.manage">
      <Maintenance />
    </RequirePermission>
  );
}

/** datetime-local value (Dhaka wall time) to ISO with +06:00 offset. */
function dhakaLocalToIso(value: string): string | null {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? `${value}:00+06:00` : null;
}

function Maintenance() {
  const { foundationReady } = useAdminSession();
  const [saved, setSaved] = useState<{ maintenance: MaintenanceSetting; terms: TermsVersionSetting } | null>(null);
  const [maintenance, setMaintenance] = useState<MaintenanceSetting>(DEFAULT_MAINTENANCE);
  const [termsVersion, setTermsVersion] = useState('');
  const [termsEffective, setTermsEffective] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    const result = await loadRuntimeConfig();
    if (result.state !== 'ok') {
      setSaved({ maintenance: DEFAULT_MAINTENANCE, terms: DEFAULT_TERMS });
      return;
    }
    setSaved({ maintenance: result.config.maintenance, terms: result.config.termsVersion });
    setMaintenance(result.config.maintenance);
    setTermsVersion(result.config.termsVersion.version);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true);
    setError('');
    const { error: saveError } = await getSupabase().rpc('admin_set_app_setting', {
      p_key: pending.key,
      p_value: pending.value,
      p_reason: reason,
    });
    setBusy(false);
    if (saveError) {
      setError('Save hoyni. Input check korun.');
      return;
    }
    setPending(null);
    setMessage({ tone: 'ok', text: 'Save hoyeche. App-gulo porer config refresh-e notun value pabe.' });
    await load();
  }

  const disabled = !foundationReady;

  return (
    <>
      <PageHeader title="Maintenance & Terms" description="Maintenance ON korle bachai kora app-e notun call/booking bondho kore message dekhabe. Admin panel shob shomoy khola thake." />
      <div className="grid gap-4">
        <FoundationNotice />
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="grid content-start gap-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-bold">Maintenance mode</h2>
              <Badge tone={saved?.maintenance.enabled ? 'danger' : 'ok'}>{saved?.maintenance.enabled ? 'Ekhon ON' : 'Ekhon OFF'}</Badge>
            </div>
            <div className="flex items-center gap-3">
              <Switch label="Maintenance" checked={maintenance.enabled} disabled={disabled} onChange={(enabled) => setMaintenance((m) => ({ ...m, enabled }))} />
              <span className="text-sm font-semibold">{maintenance.enabled ? 'ON' : 'OFF'}</span>
            </div>
            <fieldset className="grid gap-2 text-sm">
              <legend className="mb-1 font-semibold">Kon app-e</legend>
              {(['a', 'b'] as const).map((role) => (
                <label key={role} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-[rgb(var(--primary))]"
                    disabled={disabled}
                    checked={maintenance.roles.includes(role)}
                    onChange={(e) => setMaintenance((m) => ({
                      ...m,
                      roles: e.target.checked ? [...new Set([...m.roles, role])] : m.roles.filter((r) => r !== role),
                    }))}
                  />
                  {role === 'a' ? 'Guest app' : 'Listener app'}
                </label>
              ))}
            </fieldset>
            <Field label="User-ke ki message dekhabe" hint={`${maintenance.message.length}/500`}>
              <Textarea rows={3} maxLength={500} disabled={disabled} value={maintenance.message} onChange={(e) => setMaintenance((m) => ({ ...m, message: e.target.value }))} />
            </Field>
            <Button
              variant={maintenance.enabled ? 'danger' : 'primary'}
              disabled={disabled || maintenance.roles.length === 0}
              onClick={() => setPending({ key: 'maintenance', value: { enabled: maintenance.enabled, roles: maintenance.roles, message: maintenance.message.trim() } })}
            >
              Maintenance save korun
            </Button>
          </Card>

          <Card className="grid content-start gap-4">
            <h2 className="text-base font-bold">Terms version</h2>
            <p className="text-sm text-ink-soft">
              Ekhon: <strong>{saved?.terms.version || '—'}</strong>
              {saved?.terms.effective_at && <> · cholbe {dhakaTime(saved.terms.effective_at)} theke</>}. Version bodlale app user-ke notun Terms-e
              abar consent dite bolbe.
            </p>
            <Field label="Notun version" hint="Format: YYYY-MM-DD ba YYYY-MM-DD.1">
              <Input disabled={disabled} placeholder="2026-12-20" value={termsVersion} onChange={(e) => setTermsVersion(e.target.value.trim())} />
            </Field>
            <Field label="Kobe theke (Dhaka time, optional)">
              <Input type="datetime-local" disabled={disabled} value={termsEffective} onChange={(e) => setTermsEffective(e.target.value)} />
            </Field>
            <Button
              disabled={disabled || !/^\d{4}-\d{2}-\d{2}(\.\d{1,2})?$/.test(termsVersion)}
              onClick={() => setPending({ key: 'terms_version', value: { version: termsVersion, effective_at: dhakaLocalToIso(termsEffective) } })}
            >
              Terms version save korun
            </Button>
          </Card>
        </div>
      </div>
      <ReasonDialog
        open={pending !== null}
        title={pending?.key === 'maintenance' ? 'Maintenance change confirm korun' : 'Terms version change confirm korun'}
        summary={pending?.key === 'maintenance' ? (
          <p>
            Maintenance <strong>{pending.value.enabled ? 'ON' : 'OFF'}</strong> · {pending.value.roles.map((r) => (r === 'a' ? 'Guest' : 'Listener')).join(', ')}
          </p>
        ) : pending ? (
          <p>Notun version <strong>{pending.value.version}</strong>{pending.value.effective_at ? ` · ${dhakaTime(pending.value.effective_at)} theke` : ''}</p>
        ) : null}
        danger={pending?.key === 'maintenance' && pending.value.enabled}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}
