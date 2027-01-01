'use client';

import { useEffect, useMemo, useState } from 'react';
import type { TargetRole } from '@opurnota/feature-flags';
import { useKeptState } from '../lib/nav';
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
  { id: 'all', labelBn: 'All options' },
  { id: 'calling', labelBn: 'Calling and notifications' },
  { id: 'experience', labelBn: 'Display & UX' },
  { id: 'growth', labelBn: 'AI & growth' },
  { id: 'wallet_addons', labelBn: 'Wallet add-on' },
  { id: 'offline', labelBn: 'Offline & cache' },
];

const ROLE_LABELS: Record<TargetRole, string> = {
  a: 'Guest (A)',
  b: 'Listener (B)',
  admin: 'Admin',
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
  const [groupFilter, setGroupFilter] = useKeptState<'all' | AdminControlGroup>('groupFilter', 'all');
  const [search, setSearch] = useKeptState('search', '');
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
          ? 'All features and values saved in the live configuration.'
          : 'Saved in the sandbox preview (live database unchanged).',
      );
    } catch {
      setStatusMessage('Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  }

  function handleResetDefaults() {
    const defaults = createInitialAdminControlState(null);
    setItems(defaults.items);
    setRuntimeValues(DEFAULT_ADMIN_NATIVE_VALUES);
    setStatusMessage('Default settings loaded. Press Save to keep them.');
  }

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Feature and app value control</h2>
          <p className="mt-1 text-xs text-slate-600">
            Control all Guest and Listener app features, rollout %, kill switches and call parameters from here.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="min-h-10 rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-700"
          >
            Reset to default
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="min-h-10 rounded-xl bg-indigo-950 px-4 text-xs font-bold text-white disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save all changes'}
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
        <h3 className="text-sm font-bold text-slate-900">Session, network and display values (non-financial)</h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="grid gap-1 text-xs font-semibold text-slate-700">
            Ring timeout (20–90 seconds)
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
            Call auto-reconnect time (5–45 seconds)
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
            Online heartbeat (15–50 seconds)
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
            Maximum font scale (1.0 – 1.4)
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
            Minimum Guest app version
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
            Minimum Listener app version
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
            placeholder="Search features…"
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
                      Backend approval required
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
                  Rollout %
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
                  {item.enabled && !item.killSwitch ? "On (on)" : "Off (off)"}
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
                  {item.killSwitch ? 'Kill switch active' : 'Kill switch'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
