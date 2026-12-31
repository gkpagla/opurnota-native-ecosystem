'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { SupportWhatsappCard } from '@/src/components/SupportWhatsappCard';
import { SupportTelegramCard } from '@/src/components/SupportTelegramCard';
import { ScreenShareSwitchCard } from '@/src/components/ScreenShareSwitchCard';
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
      setError("Not saved. Check the input.");
      return;
    }
    setPending(null);
    setMessage({ tone: 'ok', text: "Saved. Apps will pick up the new value the next time they reload config." });
    await load();
  }

  const disabled = !foundationReady;

  return (
    <>
      <PageHeader title="Maintenance" description="When maintenance is on, new sessions and bookings are blocked in the selected apps and a message is shown. The admin panel always stays open." />
      <div className="grid gap-4">
        <FoundationNotice />
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="grid content-start gap-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-bold">Maintenance mode</h2>
              <Badge tone={saved?.maintenance.enabled ? 'danger' : 'ok'}>{saved?.maintenance.enabled ? "Now on" : "Now off"}</Badge>
            </div>
            <div className="flex items-center gap-3">
              <Switch label="Maintenance" checked={maintenance.enabled} disabled={disabled} onChange={(enabled) => setMaintenance((m) => ({ ...m, enabled }))} />
              <span className="text-sm font-semibold">{maintenance.enabled ? "On" : "Off"}</span>
            </div>
            <fieldset className="grid gap-2 text-sm">
              <legend className="mb-1 font-semibold">Which app</legend>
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
                  {role === 'a' ? "Guest app" : "Listener app"}
                </label>
              ))}
            </fieldset>
            <Field label="What message to show the user" hint={`${maintenance.message.length}/500`}>
              <Textarea rows={3} maxLength={500} disabled={disabled} value={maintenance.message} onChange={(e) => setMaintenance((m) => ({ ...m, message: e.target.value }))} />
            </Field>
            <Button
              variant={maintenance.enabled ? 'danger' : 'primary'}
              disabled={disabled || maintenance.roles.length === 0}
              onClick={() => setPending({ key: 'maintenance', value: { enabled: maintenance.enabled, roles: maintenance.roles, message: maintenance.message.trim() } })}
            >
              Save maintenance
            </Button>
          </Card>

          <SupportWhatsappCard disabled={disabled} />
          <SupportTelegramCard disabled={disabled} />
          <ScreenShareSwitchCard disabled={disabled} />

          <Card className="grid content-start gap-3">
            <h2 className="text-base font-bold">Terms version</h2>
            <p className="text-sm text-ink-soft">
              Published now: <strong>{typeof saved?.terms === 'number' ? saved.terms : "No version published"}</strong>
            </p>
            <p className="text-sm text-ink-soft">
              Edit, preview and publish Terms, Privacy and Refund text{' '}
              <Link className="font-semibold text-primary underline" href="/policies">Terms &amp; policies</Link> page. Publish a new version
              The app will ask users to consent again. Until you publish, the website shows the sample text.
            </p>
          </Card>
        </div>
      </div>
      <ReasonDialog
        reasons={pending?.value.enabled ? ["নির্ধারিত রক্ষণাবেক্ষণ", "জরুরি সমস্যা সমাধান"] : ["রক্ষণাবেক্ষণ শেষ", "সেবা চালুর জন্য প্রস্তুত"]}
        open={pending !== null}
        title="Confirm maintenance change"
        summary={pending && (
          <p>
            Maintenance <strong>{pending.value.enabled ? "On" : "Off"}</strong> · {pending.value.roles.map((r) => (r === 'a' ? 'Guest' : 'Listener')).join(', ')}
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
