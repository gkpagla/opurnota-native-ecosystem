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
      setError("সংরক্ষণ হয়নি. Input check করুন.");
      return;
    }
    setPending(null);
    setMessage({ tone: 'ok', text: "সংরক্ষণ হয়েছে. অ্যাপগুলো পরের config আবার লোড করুন-এ নতুন value পাবে." });
    await load();
  }

  const disabled = !foundationReady;

  return (
    <>
      <PageHeader title="রক্ষণাবেক্ষণ" description="রক্ষণাবেক্ষণ চালু করলে নির্বাচিত অ্যাপে নতুন কল ও বুকিং বন্ধ থাকে এবং বার্তা দেখানো হয়। অ্যাডমিন প্যানেল সব সময় খোলা থাকে।" />
      <div className="grid gap-4">
        <FoundationNotice />
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="grid content-start gap-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-bold">রক্ষণাবেক্ষণ mode</h2>
              <Badge tone={saved?.maintenance.enabled ? 'danger' : 'ok'}>{saved?.maintenance.enabled ? "এখন চালু" : "এখন বন্ধ"}</Badge>
            </div>
            <div className="flex items-center gap-3">
              <Switch label="রক্ষণাবেক্ষণ" checked={maintenance.enabled} disabled={disabled} onChange={(enabled) => setMaintenance((m) => ({ ...m, enabled }))} />
              <span className="text-sm font-semibold">{maintenance.enabled ? "চালু" : "বন্ধ"}</span>
            </div>
            <fieldset className="grid gap-2 text-sm">
              <legend className="mb-1 font-semibold">কোন অ্যাপে</legend>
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
                  {role === 'a' ? "অতিথি app" : "শ্রোতা app"}
                </label>
              ))}
            </fieldset>
            <Field label="ব্যবহারকারীকে কী বার্তা দেখাবে" hint={`${maintenance.message.length}/500`}>
              <Textarea rows={3} maxLength={500} disabled={disabled} value={maintenance.message} onChange={(e) => setMaintenance((m) => ({ ...m, message: e.target.value }))} />
            </Field>
            <Button
              variant={maintenance.enabled ? 'danger' : 'primary'}
              disabled={disabled || maintenance.roles.length === 0}
              onClick={() => setPending({ key: 'maintenance', value: { enabled: maintenance.enabled, roles: maintenance.roles, message: maintenance.message.trim() } })}
            >
              রক্ষণাবেক্ষণ সংরক্ষণ করুন
            </Button>
          </Card>

          <Card className="grid content-start gap-3">
            <h2 className="text-base font-bold">শর্তাবলি সংস্করণ</h2>
            <p className="text-sm text-ink-soft">
              এখন প্রকাশিত: <strong>{typeof saved?.terms === 'number' ? saved.terms : "কোনো সংস্করণ প্রকাশ করুন হয়নি"}</strong>
            </p>
            <p className="text-sm text-ink-soft">
              শর্তাবলি, গোপনীয়তা আর টাকা ফেরত-er লেখা edit, প্রাক্‌দর্শন আর প্রকাশ করুন{' '}
              <Link className="font-semibold text-primary underline" href="/policies">শর্তাবলি &amp; নীতিমালা</Link> পৃষ্ঠায়. নতুন সংস্করণ প্রকাশ করুন
              হলেই app ব্যবহারকারীকে আবার সম্মতি দিতে বলবে. প্রকাশ করুন না করা পর্যন্ত ওয়েবসাইট-এ নমুনা লেখা দেখায়.
            </p>
          </Card>
        </div>
      </div>
      <ReasonDialog
        open={pending !== null}
        title="রক্ষণাবেক্ষণ পরিবর্তন নিশ্চিত করুন"
        summary={pending && (
          <p>
            রক্ষণাবেক্ষণ <strong>{pending.value.enabled ? "চালু" : "বন্ধ"}</strong> · {pending.value.roles.map((r) => (r === 'a' ? 'Guest' : 'Listener')).join(', ')}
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
