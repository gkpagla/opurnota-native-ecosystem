'use client';

import { ChevronLeft, ChevronRight, Plus, UserCog } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { useAdminSession } from '@/src/lib/admin-session';
import { CATEGORIES, MENUS, type MenuDef } from '@/src/lib/menu-catalog.generated';
import { levelsToTokens, menuLevel, type AccessLevel } from '@/src/lib/permissions';
import { getSupabase } from '@/src/lib/supabase';
import { Badge, Button, Card, Field, Input, Notice, PageHeader } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';
import { cx } from '@/src/ui/primitives';

interface Row { user_id: string; nickname: string; is_owner: boolean; permissions: string[]; disabled: boolean; configured: boolean }
type Pending = { kind: 'access' | 'disable'; row: Row; disabled?: boolean };
type Levels = Record<string, AccessLevel>;

const LEVEL_LABEL: Record<AccessLevel, string> = { none: 'Off', view: 'See only', edit: 'See & edit' };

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

function levelsOf(row: Row): Levels {
  return Object.fromEntries(MENUS.map((m) => [m.id, menuLevel(row.permissions, m)]));
}

/** Off / See only / See & edit. A page with nothing to change offers only Off / See only. */
function LevelPicker({ menu, value, onChange }: { menu: MenuDef; value: AccessLevel; onChange: (l: AccessLevel) => void }) {
  const options: AccessLevel[] = menu.hasEdit ? ['none', 'view', 'edit'] : ['none', 'view'];
  return (
    <div role="radiogroup" aria-label={`${menu.label} access`} className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={value === o}
          onClick={() => onChange(o)}
          className={cx(
            'min-h-10 rounded-xl border px-2 text-xs font-semibold transition',
            value === o
              ? o === 'none' ? 'border-line bg-surface-2 text-ink' : 'border-transparent bg-primary text-on-primary'
              : 'border-line bg-surface text-ink-soft hover:bg-surface-2',
          )}
        >
          {LEVEL_LABEL[o]}
        </button>
      ))}
    </div>
  );
}

function Staff() {
  const { profile } = useAdminSession();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Levels>>({});
  const [showNew, setShowNew] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [form, setForm] = useState({ nickname: '', email: '', password: '' });
  const [reset, setReset] = useState<{ password: string; mfa: boolean } | null>(null);

  const load = useCallback(async () => {
    const { data } = await getSupabase().rpc('admin_staff_access_list');
    const list = (data as Row[] | null) ?? [];
    setRows(list);
    setDrafts(Object.fromEntries(list.map((r) => [r.user_id, levelsOf(r)])));
  }, []);
  useEffect(() => { void load(); }, [load]);

  const row = useMemo(() => rows?.find((r) => r.user_id === selectedId) ?? null, [rows, selectedId]);

  async function createAdmin() {
    setBusy(true); setError(''); setMessage('');
    const r = await staffFn({ action: 'create', ...form });
    setBusy(false);
    if (!r.ok) { setError('The account could not be created. Check the email address and use a password of at least 10 characters.'); return; }
    setForm({ nickname: '', email: '', password: '' });
    setShowNew(false);
    setMessage('Admin created. Every menu is Off. Tap the name to choose what they can see and change.');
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
        p_user: id, p_permissions: levelsToTokens(drafts[id] ?? {}), p_reason: reason,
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

  function setLevel(userId: string, ids: string[], level: AccessLevel) {
    setDrafts((d) => {
      const next = { ...(d[userId] ?? {}) };
      for (const id of ids) {
        const menu = MENUS.find((m) => m.id === id);
        next[id] = level === 'edit' && menu && !menu.hasEdit ? 'view' : level;
      }
      return { ...d, [userId]: next };
    });
  }

  // ---- One admin's access page ----
  if (row) {
    const draft = drafts[row.user_id] ?? {};
    const self = row.user_id === profile?.id;
    const saved = levelsOf(row);
    const dirty = MENUS.some((m) => (draft[m.id] ?? 'none') !== (saved[m.id] ?? 'none'));
    const locked = row.is_owner || self;
    return (
      <>
        <button type="button" onClick={() => { setSelectedId(null); setReset(null); setError(''); }} className="mb-3 inline-flex min-h-10 items-center gap-1 rounded-xl text-sm font-semibold text-ink-soft">
          <ChevronLeft size={18} aria-hidden /> All admins
        </button>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-bold">{row.nickname}</h1>
          {self && <Badge>You</Badge>}
          {row.is_owner && <Badge>Owner</Badge>}
          {row.disabled && <Badge tone="danger">Access off</Badge>}
        </div>
        {message && <Notice tone="ok">{message}</Notice>}
        {error && !pending && <Notice tone="danger">{error}</Notice>}
        {locked ? (
          <Card><p className="text-sm text-ink-soft">{row.is_owner ? 'The Owner always has full access. It cannot be changed here.' : 'You cannot change your own access.'}</p></Card>
        ) : (
          <div className="grid gap-4 pb-24">
            <p className="text-xs text-ink-soft">
              Choose what this admin can do in each menu. <b>Off</b>: the menu is hidden and the server refuses it. <b>See only</b>: they can look but not change. <b>See &amp; edit</b>: they can look and change.
            </p>
            {CATEGORIES.map((cat) => {
              const menus = MENUS.filter((m) => m.category === cat.id);
              const ids = menus.map((m) => m.id);
              return (
                <Card key={cat.id}>
                  <h2 className="mb-1 text-sm font-bold">{cat.label}</h2>
                  <p className="mb-1.5 text-[11px] font-semibold text-ink-soft">Set all menus in {cat.label} to:</p>
                  <div className="mb-3 grid grid-cols-3 gap-1.5">
                    {(['none', 'view', 'edit'] as AccessLevel[]).map((l) => (
                      <button key={l} type="button" onClick={() => setLevel(row.user_id, ids, l)} className="min-h-9 rounded-xl border border-line bg-surface-2 px-2 text-xs font-semibold text-ink hover:bg-surface">
                        {LEVEL_LABEL[l]}
                      </button>
                    ))}
                  </div>
                  <div className="grid gap-3">
                    {menus.map((m) => (
                      <div key={m.id} className="grid gap-1.5 rounded-xl bg-surface-2 p-3">
                        <p className="text-sm font-semibold">{m.label}</p>
                        <LevelPicker menu={m} value={draft[m.id] ?? 'none'} onChange={(l) => setLevel(row.user_id, [m.id], l)} />
                      </div>
                    ))}
                  </div>
                </Card>
              );
            })}
            <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface/95 p-3 backdrop-blur">
              <Button className="w-full" disabled={!dirty || busy} onClick={() => setPending({ kind: 'access', row })}>
                {dirty ? 'Save access' : 'No changes'}
              </Button>
            </div>
            <Card>
              <h2 className="mb-3 text-sm font-bold">Password and access</h2>
              <div className="grid gap-2">
                {reset ? (
                  <>
                    <Input type="password" autoComplete="new-password" placeholder="New password (10+ characters)" value={reset.password} onChange={(e) => setReset({ ...reset, password: e.target.value })} />
                    <label className="flex items-start gap-2 text-xs"><input type="checkbox" className="mt-0.5" checked={reset.mfa} onChange={(e) => setReset({ ...reset, mfa: e.target.checked })} /> Also reset 2FA (they set it up again on next sign-in)</label>
                    <Button disabled={busy || reset.password.length < 10} onClick={() => void doReset(row.user_id)}>Set password</Button>
                    <Button variant="ghost" onClick={() => setReset(null)}>Cancel</Button>
                  </>
                ) : (
                  <Button variant="secondary" onClick={() => setReset({ password: '', mfa: true })}>Change password</Button>
                )}
                <Button variant={row.disabled ? 'primary' : 'danger'} onClick={() => setPending({ kind: 'disable', row, disabled: !row.disabled })}>
                  {row.disabled ? 'Turn access on again' : 'Turn all access off'}
                </Button>
              </div>
            </Card>
          </div>
        )}
        <ReasonDialog
          reasons={['New admin', 'Dayitto bodol', 'Turn access off kora holo']}
          open={pending !== null}
          title={pending?.kind === 'disable' ? (pending.disabled ? 'Turn this admin off?' : 'Turn this admin on again?') : 'Save this access?'}
          summary={pending && (pending.kind === 'access'
            ? <ul className="grid gap-1 text-xs">{MENUS.filter((m) => (draft[m.id] ?? 'none') !== (saved[m.id] ?? 'none')).map((m) => <li key={m.id}><b>{m.label}</b>: {LEVEL_LABEL[saved[m.id] ?? 'none']} → {LEVEL_LABEL[draft[m.id] ?? 'none']}</li>)}</ul>
            : <p>{pending.row.nickname}</p>)}
          busy={busy}
          error={error}
          onConfirm={(reason) => void confirm(reason)}
          onClose={() => { setPending(null); setError(''); }}
        />
      </>
    );
  }

  // ---- List of admins ----
  return (
    <>
      <PageHeader
        title="Admins"
        description="Tap an admin to choose what they can see and change. Only the Owner can create admins or give access."
        actions={<Button onClick={() => setShowNew((v) => !v)}><Plus size={16} aria-hidden /> New admin</Button>}
      />
      <div className="grid gap-3">
        {message && <Notice tone="ok">{message}</Notice>}
        {error && !pending && <Notice tone="danger">{error}</Notice>}
        {showNew && (
          <Card>
            <h2 className="mb-3 text-sm font-bold">New admin</h2>
            <div className="grid gap-3">
              <Field label="Name"><Input value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} /></Field>
              <Field label="Email"><Input type="email" autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
              <Field label="Password (10+ characters)"><Input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
              <Button disabled={busy || !form.nickname || !form.email || form.password.length < 10} onClick={() => void createAdmin()}>Create admin</Button>
            </div>
          </Card>
        )}
        {rows === null && <p className="text-sm text-ink-soft">Loading…</p>}
        {rows?.map((r) => {
          const levels = levelsOf(r);
          const edit = MENUS.filter((m) => levels[m.id] === 'edit' && m.hasEdit).length;
          const view = MENUS.filter((m) => levels[m.id] === 'view' || (levels[m.id] === 'edit' && !m.hasEdit)).length;
          return (
            <button key={r.user_id} type="button" onClick={() => { setSelectedId(r.user_id); setMessage(''); setError(''); }} className="w-full text-left">
              <Card className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-2"><UserCog size={18} aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-semibold">{r.nickname}</span>
                    {r.user_id === profile?.id && <Badge>You</Badge>}
                    {r.is_owner && <Badge>Owner</Badge>}
                    {r.disabled && <Badge tone="danger">Off</Badge>}
                  </span>
                  <span className="block text-xs text-ink-soft">
                    {r.is_owner ? 'Full access' : edit + view === 0 ? 'No access yet' : `${edit} menus edit · ${view} menus see only`}
                  </span>
                </span>
                <ChevronRight size={18} aria-hidden className="shrink-0 text-ink-soft" />
              </Card>
            </button>
          );
        })}
      </div>
    </>
  );
}
