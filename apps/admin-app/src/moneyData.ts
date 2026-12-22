import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';

export type Row = {
  id: string; user_id: string; nickname: string | null; paisa: number; status: 'pending' | 'approved' | 'paid' | 'rejected';
  method: 'bkash' | 'nagad' | 'rocket' | null; account: string | null; ref: string | null; due_on: string | null; created_at: string;
};
export type AppRow = {
  id: string; nickname: string | null; legal_name: string | null; kyc_verified: boolean; blocked: boolean; method: 'bkash' | 'nagad' | 'bank';
  account_name: string; account_number: string; bank_name: string | null; branch: string | null; routing_number: string | null;
  shared_account: boolean; paisa: number; open_due_paisa: number; status: 'pending' | 'approved'; due_on: string; payable_now: boolean; created_at: string;
};
export type MoneyData = {
  deposit: Row[]; withdrawal: Row[]; app: AppRow[]; kycRequired: boolean; error: string; busy: boolean; reload: () => Promise<void>;
};

const MAX_PAGES = 20;

/** Reads every page, so a pending request older than the first page still shows. */
async function pages<T extends { id: string }>(fetchPage: (offset: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[] | null> {
  const all: T[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < MAX_PAGES; i++) {
    const { data, error } = await fetchPage(seen.size);
    if (error) return null;
    const rows = (data ?? []) as T[];
    const fresh = rows.filter((r) => !seen.has(r.id));
    if (!fresh.length) break;
    fresh.forEach((r) => seen.add(r.id));
    all.push(...fresh);
  }
  return all;
}

export function useMoneyData(enabled: boolean): MoneyData {
  const [state, setState] = useState<Omit<MoneyData, 'reload'>>({ deposit: [], withdrawal: [], app: [], kycRequired: false, error: '', busy: true });
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const reload = useCallback(async () => {
    setState((s) => ({ ...s, busy: true }));
    const [dep, wd, pend, appr, settings] = await Promise.all([
      pages<Row>((o) => supabase.rpc('admin_cash_requests_checked', { p_kind: 'deposit', p_offset: o })),
      pages<Row>((o) => supabase.rpc('admin_cash_requests_checked', { p_kind: 'withdrawal', p_offset: o })),
      pages<AppRow>((o) => supabase.rpc('admin_payout_requests', { p_status: 'pending', p_offset: o })),
      pages<AppRow>((o) => supabase.rpc('admin_payout_requests', { p_status: 'approved', p_offset: o })),
      supabase.rpc('admin_payout_settings'),
    ]);
    if (!alive.current) return;
    const failed = !dep || !wd || !pend || !appr;
    setState({
      deposit: (dep ?? []).filter((r) => r.status === 'pending'),
      withdrawal: (wd ?? []).filter((r) => r.status === 'pending'),
      app: [...(pend ?? []), ...(appr ?? [])],
      kycRequired: Boolean((settings.data as { kyc_required?: boolean } | null)?.kyc_required),
      error: failed ? 'তালিকা পুরোপুরি লোড হয়নি।' : '',
      busy: false,
    });
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void reload();
    const channel = supabase.channel('admin-cash')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_requests' }, () => { void reload(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [enabled, reload]);

  return { ...state, reload };
}
