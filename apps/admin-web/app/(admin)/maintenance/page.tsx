'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { FoundationNotice } from '@/src/components/FoundationNotice';
import { useAdminSession } from '@/src/lib/admin-session';
import { loadRuntimeConfig, type MaintenanceSetting } from '@/src/lib/runtime-config';
import { getSupabase } from '@/src/lib/supabase';
import { Badge, Button, Card, Field, Notice, PageHeader, Switch, Textarea } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

type Pending = { key: 'maintenance'; value: MaintenanceSetting };

const DEFAULT_MAINTENANCE: MaintenanceSetting = { enabled: false, roles: ['a', 'b'], message: '' };

export default function MaintenancePage() {
  return (
    <RequirePermission permission="settings.manage">
      <Maintenance />
    </RequirePermission>
  );
}

function Maintenance() {
  const { foundationReady } = useAdminSession();
  const [saved, setSaved] = useState<{ maintenance: MaintenanceSetting; terms: number | null } | null>(null);
  const [maintenance, setMaintenance] = useState<MaintenanceSetting>(DEFAULT_MAINTENANCE);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    const result = await loadRuntimeConfig();
    if (result.state !== 'ok') {
      setSaved({ maintenance: DEFAULT_MAINTENANCE, terms: null });
      return;
    }
    setSaved({ maintenance: result.config.maintenance, terms: result.config.termsVersion });
    setMaintenance(result.config.maintenance);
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
      <PageHeader title="Maintenance" description="Maintenance ON korle bachai kora app-e notun call/booking bondho kore message dekhabe. Admin panel shob shomoy khola thake." />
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

          <Card className="grid content-start gap-3">
            <h2 className="text-base font-bold">Terms version</h2>
            <p className="text-sm text-ink-soft">
              Ekhon published: <strong>{typeof saved?.terms === 'number' ? saved.terms : 'kono version publish hoyni'}</strong>
            </p>
            <p className="text-sm text-ink-soft">
              Terms, Privacy ar Refund-er lekha edit, preview ar publish korun{' '}
              <Link className="font-semibold text-primary underline" href="/policies">Terms &amp; Policies</Link> page-e. Notun version publish
              holei app user-ke abar consent dite bolbe. Publish na kora porjonto website-e demo lekha dekhay.
            </p>
          </Card>
        </div>
      </div>
      <ReasonDialog
        open={pending !== null}
        title="Maintenance change confirm korun"
        summary={pending && (
          <p>
            Maintenance <strong>{pending.value.enabled ? 'ON' : 'OFF'}</strong> · {pending.value.roles.map((r) => (r === 'a' ? 'Guest' : 'Listener')).join(', ')}
          </p>
        )}
        danger={pending?.value.enabled}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}
