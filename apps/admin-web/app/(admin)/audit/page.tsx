'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { FoundationNotice } from '@/src/components/FoundationNotice';
import { useAdminSession } from '@/src/lib/admin-session';
import { dhakaTime } from '@/src/lib/format';
import { getSupabase } from '@/src/lib/supabase';
import { Badge, Button, Card, EmptyState, Notice, PageHeader } from '@/src/ui/primitives';

interface AuditRow {
  cursor_key: string;
  actor_id: string;
  actor_name: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  reason: string | null;
  before_value: unknown;
  after_value: unknown;
  source: 'rpc' | 'client' | 'growth';
  created_at: string;
}

const PAGE = 50;

export default function AuditPage() {
  return (
    <RequirePermission permission="audit.read">
      <Audit />
    </RequirePermission>
  );
}

function Audit() {
  const { foundationReady } = useAdminSession();
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);

  const loadMore = useCallback(async (before: AuditRow | null) => {
    setLoading(true);
    const { data, error } = await getSupabase().rpc('admin_audit_log', {
      p_before_at: before?.created_at ?? null,
      p_before_key: before?.cursor_key ?? null,
      p_limit: PAGE,
    });
    setLoading(false);
    if (error) {
      setFailed(true);
      return;
    }
    const page = (data as AuditRow[] | null) ?? [];
    setRows((current) => (before === null ? page : [...current, ...page]));
    setDone(page.length < PAGE);
  }, []);

  useEffect(() => {
    if (foundationReady) void loadMore(null);
  }, [foundationReady, loadMore]);

  return (
    <>
      <PageHeader
        title="নিরীক্ষা লগ"
        description="এই লগে শুধু নতুন রেকর্ড যোগ হয়। পুরোনো রেকর্ড সম্পাদনা বা মুছে ফেলা যায় না। 'rpc' অ্যাডমিন RPC, 'growth' V3 RPC এবং 'client' লাইভ RPC চালানোর পর অ্যাডমিন প্যানেলের লেখা রেকর্ড বোঝায়।"
      />
      <div className="grid gap-4">
        <FoundationNotice />
        {failed && <Notice tone="danger">নিরীক্ষা লগ লোড করা যায়নি.</Notice>}
        {foundationReady && (
          <Card className="p-0">
            {rows.length === 0 && !loading ? (
              <div className="p-5"><EmptyState>এখনও কোনো রেকর্ড নেই.</EmptyState></div>
            ) : (
              <ul className="divide-y divide-line">
                {rows.map((row) => (
                  <li key={row.cursor_key} className="grid gap-1.5 px-5 py-4 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="primary">{row.action}</Badge>
                      <Badge tone={row.source === 'client' ? 'neutral' : 'ok'}>{row.source}</Badge>
                      <span className="text-ink-soft">{row.target_type} · <code className="text-xs">{row.target_id ?? '—'}</code></span>
                      <span className="ml-auto text-xs text-ink-soft">{dhakaTime(row.created_at)}</span>
                    </div>
                    <p>
                      <span className="font-semibold">{row.actor_name ?? row.actor_id.slice(0, 8)}</span>
                      {row.reason && <span className="text-ink-soft"> · কারণ: {row.reason}</span>}
                    </p>
                    {(row.before_value !== null || row.after_value !== null) && (
                      <details className="text-xs">
                        <summary className="cursor-pointer text-primary-ink">আগে / পরে</summary>
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          <pre className="overflow-x-auto rounded-lg bg-surface-2 p-2">{JSON.stringify(row.before_value, null, 2)}</pre>
                          <pre className="overflow-x-auto rounded-lg bg-surface-2 p-2">{JSON.stringify(row.after_value, null, 2)}</pre>
                        </div>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {!done && rows.length > 0 && (
              <div className="border-t border-line p-3 text-center">
                <Button variant="secondary" disabled={loading} onClick={() => void loadMore(rows[rows.length - 1] ?? null)}>
                  {loading ? "লোড হচ্ছে…" : "Aro দেখুন"}
                </Button>
              </div>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
