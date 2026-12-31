'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { LiveMonitoringCard } from '@/src/components/LiveMonitoring';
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
      <section className="relative overflow-hidden rounded-[2rem] border border-[#2DD4BF]/30 bg-gradient-to-br from-[#0B1926] via-[#103542] to-[#174859] p-6 text-white shadow-card sm:p-8">
        <div aria-hidden className="absolute -right-16 -top-16 size-64 rounded-full bg-[#2DD4BF]/20 blur-3xl" />
        <div aria-hidden className="absolute -bottom-20 left-10 size-56 rounded-full bg-[#F2C96B]/10 blur-3xl" />
        <div className="relative flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs">
            <span className="relative flex size-2.5"><span className="absolute inline-flex size-full animate-ping rounded-full bg-[#2DD4BF] opacity-70" /><span className="relative inline-flex size-2.5 rounded-full bg-[#2DD4BF]" /></span>
            {runtime ? (runtime.maintenance.enabled ? 'Maintenance in progress' : 'System operational') : 'Checking…'}
          </span>
          <img src="/opurnota-logo.webp" alt="Opurnota" className="h-12 w-auto rounded-xl bg-white/95 p-1" />
        </div>
        <p className="relative mt-5 text-sm text-white/70">Assalamu alaikum,</p>
        <h1 className="relative mt-1 text-3xl font-bold text-[#F2C96B] sm:text-4xl">{profile?.nickname ?? 'Admin'}</h1>
        <p className="relative mt-2 max-w-xl text-sm text-white/80">
          Live rules, rates and wallets run on the existing Supabase functions. See saved settings and recent audit here.
        </p>
        <div className="relative mt-5 grid gap-3 sm:grid-cols-2">
          {(rates ?? []).map((rate) => (
            <div key={rate.media} className={`rounded-2xl border-2 bg-[#0B1926]/60 p-4 ${rate.media === 'audio' ? 'border-[#2DD4BF]/70' : 'border-[#F4937A]/70'}`}>
              <p className="font-bold">{rate.media === 'audio' ? 'Audio session' : 'Video session'}</p>
              <p className={`text-sm ${rate.media === 'audio' ? 'text-[#2DD4BF]' : 'text-[#F4937A]'}`}>{taka(rate.customer_paisa)} / minute · Listener {taka(rate.listener_paisa)}</p>
            </div>
          ))}
        </div>
      </section>

      <LiveMonitoringCard />

      <FoundationNotice />

      <div className="grid gap-4 sm:grid-cols-2">
        <Stat
          label="Maintenance"
          value={runtime ? (runtime.maintenance.enabled ? 'ON' : 'OFF') : '—'}
          hint={runtime?.maintenance.enabled ? `Roles: ${runtime.maintenance.roles.join(', ')}` : 'App running normally'}
        />
        <Stat label="Feature settings" value={runtime ? flags.length : '—'} hint={killed ? `${killed} kill-switch active` : 'No kill-switch active'} />
      </div>

      {audit && (
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold">Recent audit</h2>
            <Link href="/audit" className="text-sm font-semibold text-primary-ink">View all</Link>
          </div>
          {audit.length === 0 ? (
            <p className="text-sm text-ink-soft">No records yet.</p>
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

