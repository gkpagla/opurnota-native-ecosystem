'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import type { TargetRole } from '@opurnota/feature-flags';
import { clampRollout } from '@opurnota/shared-core';
import { RequirePermission } from '@/src/components/AdminShell';
import { getSupabase, isMissingFunction } from '@/src/lib/supabase';
import { Badge, Button, Card, cx, Input, Notice, PageHeader, Switch } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

const OTP_FLAG = 'auth.registration_otp_enabled';
const ROLES: Array<{ id: TargetRole; label: string }> = [
  { id: 'a', label: "Guest" },
  { id: 'b', label: "Listener" },
  { id: 'admin', label: "Admin" },
];

export default function FlagsPage() {
  return (
    <RequirePermission permission="flags.manage">
      <Flags />
    </RequirePermission>
  );
}

/** Row of public.v3_admin_feature_flags() (growth.feature_flags, the single flag store from PR 8). */
interface FlagRow {
  key: string;
  enabled: boolean;
  rollout_percent: number;
  allowed_roles: TargetRole[];
  min_app_version: string;
  kill_switch: boolean;
  description: string;
  locked_off: boolean;
}

interface FlagItem {
  key: string;
  enabled: boolean;
  rolloutPercent: number;
  allowedRoles: TargetRole[];
  minAppVersion: string;
  killSwitch: boolean;
  description: string;
  lockedOff: boolean;
}

const toItem = (row: FlagRow): FlagItem => ({
  key: row.key,
  enabled: row.enabled,
  rolloutPercent: row.rollout_percent,
  allowedRoles: row.allowed_roles,
  minAppVersion: row.min_app_version,
  killSwitch: row.kill_switch,
  description: row.description,
  lockedOff: row.locked_off,
});

function sameItem(a: FlagItem, b: FlagItem): boolean {
  return a.enabled === b.enabled && a.killSwitch === b.killSwitch && a.rolloutPercent === b.rolloutPercent &&
    a.minAppVersion === b.minAppVersion && [...a.allowedRoles].sort().join() === [...b.allowedRoles].sort().join();
}

function Flags() {
  const [saved, setSaved] = useState<FlagItem[] | null>(null);
  const [items, setItems] = useState<FlagItem[]>([]);
  const [missing, setMissing] = useState(false);
  const [search, setSearch] = useState('');
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data, error: loadError } = await getSupabase().rpc('v3_admin_feature_flags');
    if (isMissingFunction(loadError)) {
      setMissing(true);
      setSaved([]);
      return;
    }
    if (loadError) setMessage({ tone: 'danger', text: "Could not load feature settings." });
    const rows = ((data as FlagRow[] | null) ?? []).map(toItem);
    setSaved(rows);
    setItems(rows);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const savedByKey = useMemo(() => new Map((saved ?? []).map((item) => [item.key, item])), [saved]);
  const pending = items.find((item) => item.key === pendingKey) ?? null;

  function update(key: string, patch: Partial<FlagItem>) {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true);
    setError('');
    const { error: saveError } = await getSupabase().rpc('v3_admin_configure_feature_flag', {
      p_key: pending.key,
      p_enabled: pending.enabled,
      p_rollout_percent: clampRollout(pending.rolloutPercent),
      p_allowed_roles: pending.allowedRoles,
      p_min_app_version: pending.minAppVersion.trim(),
      p_kill_switch: pending.killSwitch,
      p_reason: reason,
    });
    setBusy(false);
    if (saveError) {
      setError(saveError.message.includes('flag_locked_off') ? 'This feature setting is locked off. It cannot be turned on.' : "Not saved. Check the reason (minimum 5 characters), version format (1.0.0) and your role.");
      return;
    }
    setPendingKey(null);
    setMessage({ tone: 'ok', text: `${pending.key} Saved and written to the audit log.` });
    setSaved((current) => (current ?? []).map((item) => (item.key === pending.key ? pending : item)));
  }

  const query = search.trim().toLowerCase();
  const otp = items.find((item) => item.key === OTP_FLAG);
  const others = items.filter((item) => item.key !== OTP_FLAG && (!query || item.key.includes(query) || item.description.toLowerCase().includes(query)));

  function row(item: FlagItem) {
    const foundationReady = !missing;
    const original = savedByKey.get(item.key);
    const dirty = original ? !sameItem(original, item) : false;
    const live = item.enabled && !item.killSwitch;
    return (
      <li key={item.key} className="grid gap-3 py-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] lg:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded-md bg-surface-2 px-1.5 py-0.5 text-xs font-semibold">{item.key}</code>
            <Badge tone={live ? 'ok' : item.killSwitch ? 'danger' : 'neutral'}>{item.killSwitch ? 'KILLED' : live ? "On" : "Off"}</Badge>
            {item.lockedOff && <Badge tone="warn">Locked off (needs GK’s decision)</Badge>}
          </div>
          <p className="mt-1 text-sm text-ink-soft">{item.description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ROLES.map((role) => {
            const selected = item.allowedRoles.includes(role.id);
            return (
              <button
                key={role.id}
                type="button"
                aria-pressed={selected}
                disabled={!foundationReady}
                onClick={() => {
                  const next = selected ? item.allowedRoles.filter((r) => r !== role.id) : [...item.allowedRoles, role.id];
                  if (next.length > 0) update(item.key, { allowedRoles: next });
                }}
                className={cx(
                  'rounded-lg border px-2 py-1 text-xs font-semibold disabled:opacity-50',
                  selected ? 'border-primary bg-primary/10 text-primary-ink' : 'border-line text-ink-soft',
                )}
              >
                {role.label}
              </button>
            );
          })}
          <label className="flex items-center gap-1 whitespace-nowrap text-xs text-ink-soft">
            Rollout range
            <Input
              type="number"
              min={0}
              max={100}
              disabled={!foundationReady}
              className="min-h-8 w-16 px-2 text-xs"
              value={item.rolloutPercent}
              onChange={(e) => update(item.key, { rolloutPercent: clampRollout(Number(e.target.value)) })}
            />
            %
          </label>
          <label className="flex items-center gap-1 whitespace-nowrap text-xs text-ink-soft">
            Minimum app
            <Input
              disabled={!foundationReady}
              className="min-h-8 w-20 px-2 text-xs"
              value={item.minAppVersion}
              onChange={(e) => update(item.key, { minAppVersion: e.target.value })}
            />
          </label>
        </div>
        <div className="flex items-center gap-3">
          <Switch label={`${item.key} on/off`} checked={item.enabled} disabled={!foundationReady || item.killSwitch || item.lockedOff} onChange={(enabled) => update(item.key, { enabled })} />
          <Button
            variant={item.killSwitch ? 'danger' : 'secondary'}
            className="min-h-8 px-3 text-xs"
            disabled={!foundationReady}
            aria-pressed={item.killSwitch}
            onClick={() => update(item.key, { killSwitch: !item.killSwitch })}
          >
            <ShieldAlert size={14} aria-hidden /> Kill
          </Button>
          <Button className="min-h-8 px-3 text-xs" disabled={!dirty || !foundationReady} onClick={() => setPendingKey(item.key)}>
            Save
          </Button>
        </div>
      </li>
    );
  }

  return (
    <>
      <div className="mb-5 rounded-2xl border border-line bg-gradient-to-br from-primary/10 via-surface to-surface p-4 sm:p-6">
        <PageHeader
        title="Feature settings and kill switches"
        description="New features start OFF. When the kill switch is on, the feature is off in all apps. Money-related features stay locked while off. Give a reason of at least 5 characters for every change."
      />
      </div>
      <div className="grid gap-4">
        {missing && (
          <Notice tone="warn" title="The V3 growth migration is not applied in this project">
            Feature settings now live in growth.feature_flags (PR 8, <code>supabase/sandbox/v3</code>). Applying it in the sandbox will enable this page.
          </Notice>
        )}
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        {saved === null ? (
          <p role="status" className="text-sm text-ink-soft">Loading…</p>
        ) : (
          <>
            {otp && (
              <Card className="border-primary/40">
                <h2 className="text-base font-bold">Registration OTP</h2>
                <p className="mt-1 text-sm text-ink-soft">
                  Off by default. ON/OFF and SMS provider key <Link href="/otp" className="font-semibold text-primary underline">SMS OTP page</Link>If the key is saved and the test SMS does not succeed, OTP cannot be enabled.
                </p>
              </Card>
            )}
            <Card>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold">All feature settings</h2>
                <Input type="search" placeholder="Search feature settings…" className="max-w-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <ul className="divide-y divide-line">{others.map(row)}</ul>
            </Card>
          </>
        )}
      </div>
      <ReasonDialog
        reasons={["ফিচার চালু বা বন্ধ করা হচ্ছে", "পরীক্ষার পর সেটিংস আপডেট"]}
        open={pending !== null}
        title="Confirm feature setting change"
        summary={pending && (
          <div className="grid gap-1">
            <code className="font-semibold">{pending.key}</code>
            <span>
              {pending.killSwitch ? "Kill switch on (off)" : pending.enabled ? "On" : "Off"} · rollout range {pending.rolloutPercent}% · role{' '}
              {pending.allowedRoles.join(', ')} · minutes app {pending.minAppVersion}
            </span>
          </div>
        )}
        danger={pending?.killSwitch}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPendingKey(null); setError(''); }}
      />
    </>
  );
}
