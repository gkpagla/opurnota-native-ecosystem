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
  const [reset, setReset] = useState<{ id: string; password: string } | null>(null);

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
    if (!r.ok) { setError('Account banano jayni. Email thik ache ar password kom-pokkhe 10 okkhor?'); return; }
    setForm({ nickname: '', email: '', password: '' });
    setMessage('Notun admin toiri hoyeche. Ekhon kon section dekhte parbe ta tick diye Save korun.');
    await load();
  }

  async function doReset(id: string) {
    if (!reset) return;
    setBusy(true); setError('');
    const r = await staffFn({ action: 'reset_password', user_id: id, password: reset.password });
    setBusy(false);
    if (!r.ok) { setError('Password reset hoyni (kom-pokkhe 10 okkhor lagbe).'); return; }
    setReset(null); setMessage('Password bodlano hoyeche.');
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
      if (!failed) await staffFn({ action: 'ban', user_id: id, disabled: !!pending.disabled });
    }
    setBusy(false);
    if (failed) { setError('Save hoyni.'); return; }
    setPending(null); setMessage(`${pending.row.nickname}: save hoyeche.`);
    await load();
  }

  return (
    <>
      <PageHeader title="Staff / Admin access" description="Shudhu Owner notun admin banate, access dite ba bondho korte pare. Je section-e access nei seta tar menu-te ashbe na, server-o atkabe." />
      <div className="grid gap-4">
        {message && <Notice tone="ok">{message}</Notice>}
        {error && !pending && <Notice tone="danger">{error}</Notice>}
        <Card>
          <h2 className="mb-3 text-sm font-bold">Notun admin</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Naam"><Input value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} /></Field>
            <Field label="Email"><Input type="email" autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Password (10+ okkhor)"><Input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
          </div>
          <Button className="mt-3" disabled={busy || !form.nickname || !form.email || form.password.length < 10} onClick={() => void createAdmin()}>Admin banan</Button>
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
                {row.disabled && <Badge tone="danger">Bondho</Badge>}
                {!row.configured && !row.is_owner && <Badge>Role nei (ekhon Owner/Viewer)</Badge>}
              </div>
              {row.is_owner ? (
                <p className="text-xs text-ink-soft">Owner: shob kichu.</p>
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
                        <option value="none">Nei</option>
                        {s.read.length > 0 && <option value="view">Shudhu dekha</option>}
                        {s.manage.length > 0 && <option value="edit">Bodlate parbe</option>}
                      </Select>
                    </label>
                  ))}
                </div>
              )}
              {!self && !row.is_owner && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button onClick={() => setPending({ kind: 'access', row })}>Access save</Button>
                  <Button variant="secondary" onClick={() => setPending({ kind: 'disable', row, disabled: !row.disabled })}>
                    {row.disabled ? 'Abar chalu' : 'Access bondho'}
                  </Button>
                  {reset?.id === row.user_id ? (
                    <>
                      <Input type="password" autoComplete="new-password" placeholder="Notun password" value={reset.password} onChange={(e) => setReset({ id: row.user_id, password: e.target.value })} />
                      <Button disabled={busy || reset.password.length < 10} onClick={() => void doReset(row.user_id)}>Password din</Button>
                    </>
                  ) : (
                    <Button variant="secondary" onClick={() => setReset({ id: row.user_id, password: '' })}>Password reset</Button>
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </div>
      <ReasonDialog
        reasons={['Notun admin', 'Dayitto bodol', 'Access bondho kora holo']}
        open={pending !== null}
        title={pending?.kind === 'disable' ? (pending.disabled ? 'Admin bondho korben?' : 'Admin abar chalu korben?') : 'Access save korben?'}
        summary={pending && <p>{pending.row.nickname}</p>}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}
