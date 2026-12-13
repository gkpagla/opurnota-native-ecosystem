'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { FoundationNotice } from '@/src/components/FoundationNotice';
import { useAdminSession } from '@/src/lib/admin-session';
import { ROLE_LABELS, ROLE_PERMISSIONS, STAFF_ROLES, type StaffRole } from '@/src/lib/permissions';
import { getSupabase } from '@/src/lib/supabase';
import { Badge, Button, Card, cx, Notice, PageHeader } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

interface StaffRow {
  user_id: string;
  nickname: string;
  roles: StaffRole[];
  updated_at: string | null;
}

export default function StaffPage() {
  return (
    <RequirePermission permission="users.read">
      <Staff />
    </RequirePermission>
  );
}

function Staff() {
  const { foundationReady, can, profile } = useAdminSession();
  const [rows, setRows] = useState<StaffRow[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, StaffRole[]>>({});
  const [pendingUser, setPendingUser] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    const { data, error: loadError } = await getSupabase().rpc('admin_staff_list');
    if (loadError) {
      setRows([]);
      return;
    }
    const list = (data as StaffRow[] | null) ?? [];
    setRows(list);
    setDrafts(Object.fromEntries(list.map((row) => [row.user_id, row.roles])));
  }, []);

  useEffect(() => {
    if (foundationReady) void load();
  }, [foundationReady, load]);

  const manage = can('staff.manage');
  const pending = rows?.find((row) => row.user_id === pendingUser) ?? null;

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true);
    setError('');
    const { error: saveError } = await getSupabase().rpc('admin_set_staff_roles', {
      p_user: pending.user_id,
      p_roles: drafts[pending.user_id] ?? [],
      p_reason: reason,
    });
    setBusy(false);
    if (saveError) {
      setError('Save hoyni. Nijer owner role nije bad deya jay na.');
      return;
    }
    setPendingUser(null);
    setMessage(`${pending.nickname}-er role save hoyeche.`);
    await load();
  }

  return (
    <>
      <PageHeader
        title="Staff roles (RBAC)"
        description="Prothom Owner set korar age role chara admin-ra Owner (live-er moto). Ekbar kono Owner set hole, role chara admin shudhu Viewer. Tai shuru-tei nijeke Owner din. Finance alada permission."
      />
      <div className="grid gap-4">
        <FoundationNotice />
        {message && <Notice tone="ok">{message}</Notice>}
        <Card>
          <h2 className="mb-3 text-sm font-bold">Role ki ki korte pare</h2>
          <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {STAFF_ROLES.map((role) => (
              <div key={role} className="rounded-xl bg-surface-2 p-3">
                <dt className="font-semibold">{ROLE_LABELS[role].name}</dt>
                <dd className="text-xs text-ink-soft">{ROLE_LABELS[role].hint}</dd>
                <dd className="mt-1 text-[11px] text-ink-soft">{ROLE_PERMISSIONS[role].join(', ')}</dd>
              </div>
            ))}
          </dl>
        </Card>
        {foundationReady && rows && (
          <Card className="p-0">
            <ul className="divide-y divide-line">
              {rows.map((row) => {
                const draft = drafts[row.user_id] ?? row.roles;
                const dirty = draft.slice().sort().join() !== row.roles.slice().sort().join();
                return (
                  <li key={row.user_id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                    <div className="min-w-[10rem] flex-1">
                      <p className="font-semibold">{row.nickname} {row.user_id === profile?.id && <Badge>Apni</Badge>}</p>
                      <p className="text-xs text-ink-soft">{row.updated_at ? 'Role set kora' : 'Role set kora nei (Owner)'}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {STAFF_ROLES.map((role) => {
                        const on = draft.includes(role);
                        return (
                          <button
                            key={role}
                            type="button"
                            disabled={!manage}
                            aria-pressed={on}
                            onClick={() => {
                              const next = on ? draft.filter((r) => r !== role) : [...draft, role];
                              if (next.length > 0) setDrafts((d) => ({ ...d, [row.user_id]: next }));
                            }}
                            className={cx(
                              'rounded-lg border px-2.5 py-1 text-xs font-semibold disabled:cursor-default',
                              on ? 'border-primary bg-primary/10 text-primary-ink' : 'border-line text-ink-soft',
                            )}
                          >
                            {ROLE_LABELS[role].name}
                          </button>
                        );
                      })}
                    </div>
                    {manage && <Button className="min-h-8 px-3 text-xs" disabled={!dirty} onClick={() => setPendingUser(row.user_id)}>Save</Button>}
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </div>
      <ReasonDialog
        open={pending !== null}
        title="Staff role change confirm korun"
        summary={pending && <p>{pending.nickname}: {(drafts[pending.user_id] ?? []).map((r) => ROLE_LABELS[r].name).join(', ')}</p>}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPendingUser(null); setError(''); }}
      />
    </>
  );
}
