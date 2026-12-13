'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { FoundationNotice } from '@/src/components/FoundationNotice';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime, taka } from '@/src/lib/format';
import { loadRuntimeConfig, type RuntimeConfigResult } from '@/src/lib/runtime-config';
import { getSupabase } from '@/src/lib/supabase';
import { Badge, Card, Stat } from '@/src/ui/primitives';

interface RateRow {
  media: 'audio' | 'video';
  customer_paisa: number;
  listener_paisa: number;
}

interface AuditRow {
  cursor_key: string;
  actor_name: string | null;
  action: string;
  target_id: string | null;
  created_at: string;
}

export default function DashboardPage() {
  const { profile, can, foundationReady } = useAdminSession();
  const [rates, setRates] = useState<RateRow[] | null>(null);
  const [config, setConfig] = useState<RuntimeConfigResult | null>(null);
  const [audit, setAudit] = useState<AuditRow[] | null>(null);

  useEffect(() => {
    const supabase = getSupabase();
    if (can('rates.read')) {
      void supabase.from('cash_rates').select('media,customer_paisa,listener_paisa').order('media').then(({ data }) => setRates((data as RateRow[] | null) ?? []));
    }
    void loadRuntimeConfig().then(setConfig);
    if (foundationReady && can('audit.read')) {
      void supabase.rpc('admin_audit_log', { p_before_at: null, p_before_key: null, p_limit: 5 }).then(({ data }) => setAudit((data as AuditRow[] | null) ?? []));
    }
  }, [can, foundationReady]);

  const runtime = config?.state === 'ok' ? config.config : null;
  const flags = runtime ? Object.values(runtime.flags) : [];
  const killed = flags.filter((flag) => flag.killSwitch).length;

  return (
    <div className="grid gap-6">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-ocean via-[#0A4A4F] to-brand-teal p-6 text-white shadow-card sm:p-8">
        <div aria-hidden className="absolute -right-16 -top-16 size-64 rounded-full bg-brand-mint/20 blur-2xl" />
        <p className="text-sm text-white/75">Assalamu alaikum,</p>
        <h1 className="mt-1 text-3xl font-bold">{profile?.nickname ?? 'Admin'}</h1>
        <p className="mt-2 max-w-xl text-sm text-white/80">
          Live rule, rate ar wallet existing Supabase function diyei chole. Ei panel shudhu additive kaj kore, shob sensitive change audit log-e jay.
        </p>
      </section>

      <FoundationNotice />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {(rates ?? []).map((rate) => (
          <Stat
            key={rate.media}
            label={rate.media === 'audio' ? 'Audio rate / min' : 'Video rate / min'}
            value={taka(rate.customer_paisa)}
            hint={`Listener pay ${taka(rate.listener_paisa)}`}
          />
        ))}
        <Stat
          label="Maintenance"
          value={runtime ? (runtime.maintenance.enabled ? 'ON' : 'OFF') : '—'}
          hint={runtime?.maintenance.enabled ? `Roles: ${runtime.maintenance.roles.join(', ')}` : 'App normal cholche'}
        />
        <Stat label="Feature flags (saved)" value={runtime ? flags.length : '—'} hint={killed ? `${killed}-ta kill-switch active` : 'Kono kill-switch nei'} />
      </div>

      {audit && (
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold">Shorboshesh audit</h2>
            <Link href="/audit" className="text-sm font-semibold text-primary-ink">Shob dekhun</Link>
          </div>
          {audit.length === 0 ? (
            <p className="text-sm text-ink-soft">Ekhono kono entry nei.</p>
          ) : (
            <ul className="divide-y divide-line">
              {audit.map((row) => (
                <li key={row.cursor_key} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
                  <Badge tone="primary">{row.action}</Badge>
                  <span className="min-w-0 flex-1 truncate text-ink-soft">{row.target_id}</span>
                  <span className="text-xs text-ink-soft">{row.actor_name ?? '—'} · {dhakaTime(row.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
