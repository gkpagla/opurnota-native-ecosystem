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
  { id: 'a', label: "অতিথি" },
  { id: 'b', label: "শ্রোতা" },
  { id: 'admin', label: "অ্যাডমিন" },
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
    if (loadError) setMessage({ tone: 'danger', text: "ফিচার সেটিংস লোড করা যায়নি." });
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
      setError(saveError.message.includes('flag_locked_off') ? 'এই ফিচার সেটিং বন্ধ অবস্থায় লক করা। চালু করা যাবে না।' : "সংরক্ষণ হয়নি. কারণ (মিনিট 5 অক্ষর), সংস্করণ format (1.0.0) আর ভূমিকা যাচাই করুন.");
      return;
    }
    setPendingKey(null);
    setMessage({ tone: 'ok', text: `${pending.key} সংরক্ষিত হয়েছে, নিরীক্ষা লগে লেখা হয়েছে.` });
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
            <Badge tone={live ? 'ok' : item.killSwitch ? 'danger' : 'neutral'}>{item.killSwitch ? 'KILLED' : live ? "চালু" : "বন্ধ"}</Badge>
            {item.lockedOff && <Badge tone="warn">বন্ধ অবস্থায় লক করা (জিকের decision লাগবে)</Badge>}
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
            চালুর পরিসর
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
            সর্বনিম্ন অ্যাপ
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
            সংরক্ষণ
          </Button>
        </div>
      </li>
    );
  }

  return (
    <>
      <div className="mb-5 rounded-2xl border border-line bg-gradient-to-br from-primary/10 via-surface to-surface p-4 sm:p-6">
        <PageHeader
        title="ফিচার সেটিংস ও বন্ধ করার নিয়ন্ত্রণ"
        description="নতুন ফিচার প্রাথমিকভাবে বন্ধ থাকে। বন্ধ করার নিয়ন্ত্রণ চালু থাকলে ফিচারটি সব অ্যাপে বন্ধ থাকে। টাকার সঙ্গে যুক্ত ফিচার বন্ধ অবস্থায় লক করা থাকে। প্রতিটি পরিবর্তনে অন্তত ৫ অক্ষরের কারণ দিন।"
      />
      </div>
      <div className="grid gap-4">
        {missing && (
          <Notice tone="warn" title="V3 growth মাইগ্রেশন এই project-এ প্রয়োগ করা নেই">
            ফিচার ফিচার সেটিং এখন growth.feature_flags-e থাকে (PR 8, <code>supabase/sandbox/v3</code>). পরীক্ষামূলক পরিবেশে ওটি প্রয়োগ করলে এই পৃষ্ঠা চালু হবে.
          </Notice>
        )}
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        {saved === null ? (
          <p role="status" className="text-sm text-ink-soft">লোড হচ্ছে…</p>
        ) : (
          <>
            {otp && (
              <Card className="border-primary/40">
                <h2 className="text-base font-bold">নিবন্ধনের ওটিপি</h2>
                <p className="mt-1 text-sm text-ink-soft">
                  প্রাথমিকভাবে বন্ধ. ON/OFF আর এসএমএস সেবাদাতা কী <Link href="/otp" className="font-semibold text-primary underline">এসএমএস ওটিপি পৃষ্ঠা</Link>-এ. কী সংরক্ষণ করে পরীক্ষামূলক এসএমএস সফল না হলে ওটিপি চালু হয় না.
                </p>
              </Card>
            )}
            <Card>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold">সব ফিচার সেটিং</h2>
                <Input type="search" placeholder="ফিচার সেটিং খুঁজুন…" className="max-w-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <ul className="divide-y divide-line">{others.map(row)}</ul>
            </Card>
          </>
        )}
      </div>
      <ReasonDialog
        open={pending !== null}
        title="ফিচার সেটিং পরিবর্তন নিশ্চিত করুন"
        summary={pending && (
          <div className="grid gap-1">
            <code className="font-semibold">{pending.key}</code>
            <span>
              {pending.killSwitch ? "বন্ধ করার নিয়ন্ত্রণ চালু (বন্ধ)" : pending.enabled ? "চালু" : "বন্ধ"} · চালুর পরিসর {pending.rolloutPercent}% · ভূমিকা{' '}
              {pending.allowedRoles.join(', ')} · মিনিট app {pending.minAppVersion}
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
