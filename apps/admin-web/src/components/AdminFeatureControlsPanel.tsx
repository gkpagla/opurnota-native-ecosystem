'use client';

import { useEffect, useMemo, useState } from 'react';
import type { TargetRole } from '@opurnota/feature-flags';
import {
  DEFAULT_ADMIN_NATIVE_VALUES,
  clampRollout,
  type AdminControlGroup,
  type AdminFeatureControlItem,
  type AdminNativeRuntimeValues,
} from '@opurnota/shared-core';
import {
  createInitialAdminControlState,
  createLocalSandboxControlTransport,
  serializeAdminControlState,
  type AdminControlTransport,
} from '../feature-control-store';

const GROUPS: ReadonlyArray<{ id: 'all' | AdminControlGroup; labelBn: string }> = [
  { id: 'all', labelBn: 'সব অপশন' },
  { id: 'calling', labelBn: 'কলিং ও নোটিফিকেশন' },
  { id: 'experience', labelBn: 'ডিসপ্লে ও ইউএক্স' },
  { id: 'growth', labelBn: 'এআই ও গ্রোথ' },
  { id: 'wallet_addons', labelBn: 'ওয়ালেট অ্যাড-অন' },
  { id: 'offline', labelBn: 'অফলাইন ও ক্যাশ' },
];

const ROLE_LABELS: Record<TargetRole, string> = {
  a: 'অতিথি (A)',
  b: 'শ্রোতা (B)',
  admin: 'অ্যাডমিন',
};

export interface AdminFeatureControlsPanelProps {
  transport?: AdminControlTransport;
  mode?: 'sandbox' | 'production';
}

export function AdminFeatureControlsPanel({
  transport,
  mode = 'sandbox',
}: AdminFeatureControlsPanelProps) {
  const activeTransport = useMemo(
    () => transport ?? createLocalSandboxControlTransport(),
    [transport],
  );
  const initial = useMemo(() => createInitialAdminControlState(), []);

  const [items, setItems] = useState<AdminFeatureControlItem[]>(initial.items);
  const [runtimeValues, setRuntimeValues] = useState<AdminNativeRuntimeValues>(initial.runtimeValues);
  const [groupFilter, setGroupFilter] = useState<'all' | AdminControlGroup>('all');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    let active = true;
    void activeTransport.load().then((bundle) => {
      if (!active || !bundle) return;
      const hydrated = createInitialAdminControlState(bundle);
      setItems(hydrated.items);
      setRuntimeValues(hydrated.runtimeValues);
    });
    return () => {
      active = false;
    };
  }, [activeTransport]);

  const filteredItems = useMemo(() => {
    const query = search.trim().toLowerCase();
    return items.filter((item) => {
      if (groupFilter !== 'all' && item.group !== groupFilter) return false;
      if (!query) return true;
      return (
        item.key.toLowerCase().includes(query) ||
        item.labelBn.toLowerCase().includes(query) ||
        item.description.toLowerCase().includes(query)
      );
    });
  }, [items, groupFilter, search]);

  function updateItem(key: string, patch: Partial<AdminFeatureControlItem>) {
    setItems((prev) =>
      prev.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );
  }

  function toggleRole(item: AdminFeatureControlItem, role: TargetRole) {
    const exists = item.allowedRoles.includes(role);
    const nextRoles = exists
      ? item.allowedRoles.filter((r) => r !== role)
      : [...item.allowedRoles, role];
    updateItem(item.key, { allowedRoles: nextRoles.length > 0 ? nextRoles : [role] });
  }

  async function handleSave() {
    setSaving(true);
    setStatusMessage('');
    try {
      const bundle = serializeAdminControlState(items, runtimeValues);
      await activeTransport.save(bundle);
      setStatusMessage(
        mode === 'production'
          ? 'সব ফিচার ও ভ্যালু লাইভ কনফিগারেশনে সংরক্ষিত হয়েছে।'
          : 'স্যান্ডবক্স প্রিভিউতে সংরক্ষিত হয়েছে (লাইভ ডাটাবেস অপরিবর্তিত)।',
      );
    } catch {
      setStatusMessage('সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setSaving(false);
    }
  }

  function handleResetDefaults() {
    const defaults = createInitialAdminControlState(null);
    setItems(defaults.items);
    setRuntimeValues(DEFAULT_ADMIN_NATIVE_VALUES);
    setStatusMessage('ডিফল্ট সেটিংস লোড হয়েছে। সংরক্ষণ করতে সেভ বাটনে চাপুন।');
  }

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <h2 className="text-lg font-bold text-slate-900">ফিচার ও অ্যাপ ভ্যালু কন্ট্রোল</h2>
          <p className="mt-1 text-xs text-slate-600">
            অতিথি ও শ্রোতা অ্যাপের সব ফিচার, রোলআউট %, কিল-সুইচ এবং কল প্যারামিটার এখান থেকে নিয়ন্ত্রণ করুন।
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="min-h-10 rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-700"
          >
            ডিফল্ট রিসেট
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="min-h-10 rounded-xl bg-indigo-950 px-4 text-xs font-bold text-white disabled:opacity-50"
          >
            {saving ? 'সংরক্ষণ হচ্ছে…' : 'সব পরিবর্তন সেভ করুন'}
          </button>
        </div>
      </header>

      {statusMessage && (
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-900">
          {statusMessage}
        </p>
      )}

      {/* Tunable Native Operational Values */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-bold text-slate-900">কল, নেটওয়ার্ক ও ডিসপ্লে ভ্যালু (নন-ফিন্যান্সিয়াল)</h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="grid gap-1 text-xs font-semibold text-slate-700">
            রিং টাইমআউট (২০–৯০ সেকেন্ড)
            <input
              type="number"
              min={20}
              max={90}
              value={runtimeValues.ringTimeoutSeconds}
              onChange={(e) =>
                setRuntimeValues((v) => ({ ...v, ringTimeoutSeconds: Number(e.target.value) }))
              }
              className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm"
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-slate-700">
            কল অটো-রিকানেক্ট সময় (৫–৪৫ সেকেন্ড)
            <input
              type="number"
              min={5}
              max={45}
              value={runtimeValues.reconnectGraceSeconds}
              onChange={(e) =>
                setRuntimeValues((v) => ({ ...v, reconnectGraceSeconds: Number(e.target.value) }))
              }
              className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm"
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-slate-700">
            অনলাইন হার্টবিট (১৫–৫০ সেকেন্ড)
            <input
              type="number"
              min={15}
              max={50}
              value={runtimeValues.presenceHeartbeatSeconds}
              onChange={(e) =>
                setRuntimeValues((v) => ({ ...v, presenceHeartbeatSeconds: Number(e.target.value) }))
              }
              className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm"
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-slate-700">
            সর্বোচ্চ ফন্ট স্কেল (১.০ – ১.৪)
            <input
              type="number"
              step={0.05}
              min={1.0}
              max={1.4}
              value={runtimeValues.maxFontScaleMultiplier}
              onChange={(e) =>
                setRuntimeValues((v) => ({ ...v, maxFontScaleMultiplier: Number(e.target.value) }))
              }
              className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm"
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-slate-700">
            ন্যূনতম গেস্ট অ্যাপ ভার্সন
            <input
              type="text"
              value={runtimeValues.minSupportedGuestVersion}
              onChange={(e) =>
                setRuntimeValues((v) => ({ ...v, minSupportedGuestVersion: e.target.value }))
              }
              className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm"
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-slate-700">
            ন্যূনতম শ্রোতা অ্যাপ ভার্সন
            <input
              type="text"
              value={runtimeValues.minSupportedListenerVersion}
              onChange={(e) =>
                setRuntimeValues((v) => ({ ...v, minSupportedListenerVersion: e.target.value }))
              }
              className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm"
            />
          </label>
        </div>
      </div>

      {/* Feature Flag Filter & Search */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {GROUPS.map((group) => (
              <button
                key={group.id}
                type="button"
                aria-pressed={groupFilter === group.id}
                onClick={() => setGroupFilter(group.id)}
                className={`min-h-9 rounded-lg border px-3 text-xs font-semibold ${
                  groupFilter === group.id
                    ? 'border-indigo-950 bg-indigo-950 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}
              >
                {group.labelBn}
              </button>
            ))}
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ফিচার খুঁজুন…"
            className="min-h-9 rounded-lg border border-slate-300 px-3 text-xs"
          />
        </div>

        <ul className="divide-y divide-slate-100">
          {filteredItems.map((item) => (
            <li key={item.key} className="grid gap-3 py-4 lg:grid-cols-[1.4fr_1fr_auto] lg:items-center">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-sm text-slate-900">{item.labelBn}</strong>
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                    {item.key}
                  </code>
                  {item.requiresBackendApproval && (
                    <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                      ব্যাকএন্ড অনুমোদন প্রয়োজন
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-600">{item.description}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(['a', 'b', 'admin'] as const).map((role) => {
                  const selected = item.allowedRoles.includes(role);
                  return (
                    <button
                      key={role}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleRole(item, role)}
                      className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                        selected
                          ? 'border-teal-700 bg-teal-50 text-teal-900'
                          : 'border-slate-200 text-slate-500'
                      }`}
                    >
                      {ROLE_LABELS[role]}
                    </button>
                  );
                })}
                <label className="flex items-center gap-1 text-xs text-slate-700">
                  রোলআউট %
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={item.rolloutPercent}
                    onChange={(e) =>
                      updateItem(item.key, { rolloutPercent: clampRollout(Number(e.target.value)) })
                    }
                    className="w-16 rounded border border-slate-300 px-2 py-1 text-xs"
                  />
                </label>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-pressed={item.enabled && !item.killSwitch}
                  disabled={item.killSwitch}
                  onClick={() => updateItem(item.key, { enabled: !item.enabled })}
                  className={`min-h-9 rounded-lg px-3 text-xs font-bold ${
                    item.enabled && !item.killSwitch
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-700'
                  } disabled:opacity-40`}
                >
                  {item.enabled && !item.killSwitch ? "চালু (চালু)" : "বন্ধ (বন্ধ)"}
                </button>
                <button
                  type="button"
                  aria-pressed={item.killSwitch}
                  onClick={() => updateItem(item.key, { killSwitch: !item.killSwitch })}
                  className={`min-h-9 rounded-lg border px-3 text-xs font-bold ${
                    item.killSwitch
                      ? 'border-rose-700 bg-rose-700 text-white'
                      : 'border-rose-200 bg-rose-50 text-rose-800'
                  }`}
                >
                  {item.killSwitch ? 'কিল-সুইচ সক্রিয়' : 'কিল-সুইচ'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
