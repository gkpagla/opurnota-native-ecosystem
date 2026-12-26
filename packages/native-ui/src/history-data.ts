import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Port of the live web lib/history.ts (Guest only).
 * Every query is also filtered by the signed-in user's id. 100 paisa = ৳1. Dates in Asia/Dhaka.
 * cash_ledger is the source of truth for money; cash_requests is shown only for status.
 */
export const PAGE_SIZE = 20;

export type DateRange = { from: string; to: string };
export function dhakaBounds({ from, to }: DateRange) {
  const valid = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  const start = valid(from) ? new Date(`${from}T00:00:00+06:00`) : null;
  const endDay = valid(to) ? new Date(`${to}T00:00:00+06:00`) : null;
  const end = endDay ? new Date(endDay.getTime() + 86_400_000) : null;
  return {
    start: start && !Number.isNaN(start.getTime()) ? start.toISOString() : null,
    end: end && !Number.isNaN(end.getTime()) ? end.toISOString() : null,
  };
}

export type CallMediaFilter = 'all' | 'audio' | 'video';
export type CallStatusFilter = 'all' | 'completed' | 'not_connected' | 'pending';
export type CallStatus = 'ringing' | 'live' | 'completed' | 'not_connected';
const CALL_COLS = 'id,media,state,expires_at,accepted_at,media_at,free_seconds,stop_at,paid_seconds,closed_at,listener_id';
type CallRow = {
  id: string; media: string; state: 'ringing' | 'connected' | 'closed'; expires_at: string; accepted_at: string | null;
  media_at: string | null; free_seconds: number | null; stop_at: string | null; paid_seconds: number | null; closed_at: string | null; listener_id: string | null;
};
export type CallItem = {
  id: string; media: string; status: CallStatus; at: string; connectedSeconds: number | null;
  freeAllocated: number; freeUsed: number | null; paidSeconds: number | null; chargePaisa: number | null; listenerId: string | null;
};

function micros(value: string) {
  const fraction = value.match(/\.(\d+)/)?.[1] ?? '';
  return Date.parse(value) * 1000 + Number(fraction.padEnd(6, '0').slice(3, 6));
}
function elapsedSeconds(c: CallRow) {
  if (c.state !== 'closed' || !c.media_at || !c.closed_at) return null;
  const closed = micros(c.closed_at);
  const end = c.stop_at ? Math.min(micros(c.stop_at), closed) : closed;
  const s = Math.floor((end - micros(c.media_at)) / 1_000_000);
  return Number.isFinite(s) ? Math.max(0, s) : null;
}
function statusOf(c: CallRow): CallStatus {
  if (c.state === 'ringing') return 'ringing';
  if (c.state === 'connected') return 'live';
  return c.media_at ? 'completed' : 'not_connected';
}

export async function fetchCalls(db: SupabaseClient, userId: string,
  f: { media: CallMediaFilter; status: CallStatusFilter; range: DateRange }, cursor?: string) {
  let q = db.from('cash_dispatches').select(CALL_COLS).eq('caller_id', userId);
  if (f.media !== 'all') q = q.eq('media', f.media);
  if (f.status === 'completed') q = q.eq('state', 'closed').not('media_at', 'is', null);
  if (f.status === 'not_connected') q = q.eq('state', 'closed').is('media_at', null);
  if (f.status === 'pending') q = q.in('state', ['ringing', 'connected']);
  const { start, end } = dhakaBounds(f.range);
  if (start) q = q.gte('expires_at', start);
  if (end) q = q.lt('expires_at', end);
  if (cursor) q = q.lt('expires_at', cursor);
  const { data, error } = await q.order('expires_at', { ascending: false }).limit(PAGE_SIZE + 1);
  if (error) throw error;
  const rows = (data ?? []) as CallRow[];
  const hasMore = rows.length > PAGE_SIZE;
  const page = rows.slice(0, PAGE_SIZE);
  const charges = new Map<string, number>();
  if (page.length) {
    const res = await db.from('cash_ledger').select('source,paisa')
      .eq('user_id', userId).eq('kind', 'charge').in('source', page.map((c) => c.id));
    if (res.error) throw res.error;
    for (const r of (res.data ?? []) as { source: string; paisa: number }[]) charges.set(r.source, Math.abs(Number(r.paisa)));
  }
  const items: CallItem[] = page.map((c) => {
    const status = statusOf(c);
    const elapsed = elapsedSeconds(c);
    const allocated = c.free_seconds ?? 0;
    const settled = status === 'completed' || status === 'not_connected';
    return {
      id: c.id, media: c.media, status, listenerId: c.listener_id,
      at: c.media_at ?? c.accepted_at ?? new Date(Date.parse(c.expires_at) - 30_000).toISOString(),
      connectedSeconds: elapsed, freeAllocated: allocated,
      freeUsed: elapsed === null ? null : Math.min(elapsed, allocated),
      paidSeconds: status === 'completed' ? c.paid_seconds : null,
      chargePaisa: settled ? (charges.get(c.id) ?? 0) : null,
    };
  });
  return { items, hasMore, nextCursor: page.length ? page[page.length - 1]?.expires_at : undefined };
}

export type LedgerKind = 'deposit' | 'charge' | 'refund' | 'adjustment' | 'bonus';
export type WalletFilter = 'all' | 'deposit' | 'charge' | 'refund' | 'adjustment';
export type RequestStatus = 'pending' | 'approved' | 'paid' | 'rejected';
const GROUP_A_KINDS: LedgerKind[] = ['deposit', 'charge', 'refund', 'adjustment', 'bonus'];
const kindsFor = (f: WalletFilter): LedgerKind[] => f === 'all' ? GROUP_A_KINDS : f === 'adjustment' ? ['adjustment', 'bonus'] : [f];
export type LedgerEntry = { id: number; kind: LedgerKind; paisa: number; source: string; note: string; created_at: string };
export type DepositRequest = { id: string; paisa: number; status: RequestStatus; created_at: string };

export async function fetchLedgerPage(db: SupabaseClient, userId: string, filter: WalletFilter, range: DateRange, beforeId?: number) {
  let q = db.from('cash_ledger').select('id,kind,paisa,source,note,created_at').eq('user_id', userId).in('kind', kindsFor(filter));
  const { start, end } = dhakaBounds(range);
  if (start) q = q.gte('created_at', start);
  if (end) q = q.lt('created_at', end);
  if (beforeId !== undefined) q = q.lt('id', beforeId);
  const { data, error } = await q.order('id', { ascending: false }).limit(PAGE_SIZE + 1);
  if (error) throw error;
  const rows = ((data ?? []) as LedgerEntry[]).map((r) => ({ ...r, paisa: Number(r.paisa) }));
  return { entries: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE };
}

export async function fetchDepositState(db: SupabaseClient, userId: string) {
  const [reqs, credits] = await Promise.all([
    db.from('cash_requests').select('id,paisa,status,created_at').eq('user_id', userId).eq('kind', 'deposit')
      .order('created_at', { ascending: false }).limit(1000),
    db.from('cash_ledger').select('source').eq('user_id', userId).eq('kind', 'deposit').limit(1000),
  ]);
  if (reqs.error) throw reqs.error;
  if (credits.error) throw credits.error;
  return {
    requests: ((reqs.data ?? []) as DepositRequest[]).map((r) => ({ ...r, paisa: Number(r.paisa) })),
    credited: new Set(((credits.data ?? []) as { source: string }[]).map((r) => r.source)),
  };
}

export async function fetchLedgerTotals(db: SupabaseClient, userId: string) {
  const totals: Record<LedgerKind, number> = { deposit: 0, charge: 0, refund: 0, adjustment: 0, bonus: 0 };
  for (let page = 0; page < 20; page++) {
    const { data, error } = await db.from('cash_ledger').select('kind,paisa').eq('user_id', userId).in('kind', GROUP_A_KINDS)
      .order('id').range(page * 1000, page * 1000 + 999);
    if (error) throw error;
    for (const r of (data ?? []) as { kind: LedgerKind; paisa: number }[]) totals[r.kind] += Number(r.paisa);
    if (!data || data.length < 1000) break;
  }
  return totals;
}
