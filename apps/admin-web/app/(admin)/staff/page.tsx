'use client';

import { useCallback, useEffect, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import { ACCESS_SECTIONS, levelsToPermissions, sectionLevel, type AccessLevel } from '@/src/lib/permissions';
import { getSupabase } from '@/src/lib/supabase';
import { Badge, Button, Card, Field, Input, Notice, PageHeader, Select } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

interface Row { user_id: string; nickname: string; is_owner: boolean; permissions: string[]; disabled: boolean; configured: boolean }
type Pending = { kind: 'access' | 'disable'; row: Row; disabled?: boolean };

export default function StaffPage() {
  return (
    <RequirePermission permission="staff.manage">
      <Staff />
    </RequirePermission>
  );
}

async function staffFn(body: Record<string, unknown>): Promise<{ ok: boolean; error?: string; user_id?: string }> {
  const { data } = await getSupabase().auth.getSession();
  const { data: res, error } = await getSupabase().functions.invoke('admin-staff', {
    body,
    headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` },
  });
  if (error) return { ok: false, error: 'failed' };
  return res as { ok: boolean; error?: string; user_id?: string };
}

function Staff() {
  const { profile } = useAdminSession();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Record<string, AccessLevel>>>({});
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [form, setForm] = useState({ nickname: '', email: '', password: '' });
  const [reset, setReset] = useState<{ id: string; password: string; mfa: boolean } | null>(null);

  const load = useCallback(async () => {
    const { data } = await getSupabase().rpc('admin_staff_access_list');
    const list = (data as Row[] | null) ?? [];
    setRows(list);
    setDrafts(Object.fromEntries(list.map((r) => [r.user_id, Object.fromEntries(ACCESS_SECTIONS.map((s) => [s.id, sectionLevel(r.permissions, s)]))])));
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function createAdmin() {
    setBusy(true); setError(''); setMessage('');
    const r = await staffFn({ action: 'create', ...form });
    setBusy(false);
    if (!r.ok) { setError('The account could not be created. Check the email address and use a password of at least 10 characters.'); return; }
    setForm({ nickname: '', email: '', password: '' });
    setMessage('Admin created with no access. Choose what they can see and change, then save.');
    await load();
  }

  async function doReset(id: string) {
    if (!reset) return;
    setBusy(true); setError('');
    const r = await staffFn({ action: 'reset_password', user_id: id, password: reset.password, reset_mfa: reset.mfa });
    setBusy(false);
    if (!r.ok) { setError('The password was not changed (it needs at least 10 characters).'); return; }
    setReset(null); setMessage('Password changed. The old sessions were ended.');
  }

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true); setError('');
    const id = pending.row.user_id;
    let failed = false;
    if (pending.kind === 'access') {
      const { error: e } = await getSupabase().rpc('admin_set_staff_access', {
        p_user: id, p_permissions: levelsToPermissions(drafts[id] ?? {}), p_reason: reason,
      });
      failed = !!e;
    } else {
      const { error: e } = await getSupabase().rpc('admin_set_staff_disabled', { p_user: id, p_disabled: !!pending.disabled, p_reason: reason });
      failed = !!e;
      if (!failed) {
        const ban = await staffFn({ action: 'ban', user_id: id, disabled: !!pending.disabled });
        if (!ban.ok) setMessage('Access is already off, but the sign-in ban could not be applied. Try again.');
      }
    }
    setBusy(false);
    if (failed) { setError('Not saved.'); return; }
    setPending(null); setMessage((m) => m || `${pending.row.nickname}: saved.`);
    await load();
  }

  return (
    <>
      <PageHeader title="Staff / Admin access" description="Only the Owner can create admins, give access or turn access off. A section without access is hidden from the menu and the server refuses it too." />
      <div className="grid gap-4">
        {message && <Notice tone="ok">{message}</Notice>}
        {error && !pending && <Notice tone="danger">{error}</Notice>}
        <Card>
          <h2 className="mb-3 text-sm font-bold">New admin</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Name"><Input value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} /></Field>
            <Field label="Email"><Input type="email" autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Password (10+ characters)"><Input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
          </div>
          <Button className="mt-3" disabled={busy || !form.nickname || !form.email || form.password.length < 10} onClick={() => void createAdmin()}>Create admin</Button>
        </Card>
        {rows?.map((row) => {
          const draft = drafts[row.user_id] ?? {};
          const self = row.user_id === profile?.id;
          return (
            <Card key={row.user_id}>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <p className="font-semibold">{row.nickname}</p>
                {self && <Badge>You</Badge>}
                {row.is_owner && <Badge>Owner</Badge>}
                {row.disabled && <Badge tone="danger">Off</Badge>}
                {!row.configured && !row.is_owner && <Badge>No access yet</Badge>}
              </div>
              {row.is_owner ? (
                <p className="text-xs text-ink-soft">Owner: full access.</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {ACCESS_SECTIONS.map((s) => (
                    <label key={s.id} className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm">
                      <span>{s.label}</span>
                      <Select
                        className="w-32"
                        disabled={self}
                        value={draft[s.id] ?? 'none'}
                        onChange={(e) => setDrafts((d) => ({ ...d, [row.user_id]: { ...(d[row.user_id] ?? {}), [s.id]: e.target.value as AccessLevel } }))}
                      >
                        <option value="none">No access</option>
                        {s.read.length > 0 && <option value="view">View only</option>}
                        {s.manage.length > 0 && <option value="edit">Can change</option>}
                      </Select>
                    </label>
                  ))}
                </div>
              )}
              {!self && !row.is_owner && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button onClick={() => setPending({ kind: 'access', row })}>Save access</Button>
                  <Button variant="secondary" onClick={() => setPending({ kind: 'disable', row, disabled: !row.disabled })}>
                    {row.disabled ? 'Turn on again' : 'Turn access off'}
                  </Button>
                  {reset?.id === row.user_id ? (
                    <>
                      <Input type="password" autoComplete="new-password" placeholder="New password" value={reset.password} onChange={(e) => setReset({ ...reset, id: row.user_id, password: e.target.value })} />
                      <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={reset.mfa} onChange={(e) => setReset({ ...reset, mfa: e.target.checked })} /> Also reset 2FA (they enrol again on next sign-in)</label>
                      <Button disabled={busy || reset.password.length < 10} onClick={() => void doReset(row.user_id)}>Set password</Button>
                    </>
                  ) : (
                    <Button variant="secondary" onClick={() => setReset({ id: row.user_id, password: '', mfa: true })}>Reset password</Button>
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </div>
      <ReasonDialog
        reasons={['New admin', 'Dayitto bodol', 'Turn access off kora holo']}
        open={pending !== null}
        title={pending?.kind === 'disable' ? (pending.disabled ? 'Turn this admin off?' : 'Turn this admin on again?') : 'Save this access?'}
        summary={pending && <p>{pending.row.nickname}</p>}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}
