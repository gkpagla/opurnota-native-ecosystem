'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { RequirePermission } from '@/src/components/AdminShell';
import { AppPage, Group, Hero, Row, Sheet } from '@/src/components/AccountParts';
import { rpc, type Category, type MonthlyRow } from '@/src/lib/account';
import { addDays, dhakaToday, monthStart } from '@/src/lib/finance';
import { paisaToInput, parseTaka, taka } from '@/src/lib/format';
import { useAdminSession } from '@/src/lib/admin-session';
import { Badge, Button, Input, Notice, Select } from '@/src/ui/primitives';

export default function Page() {
  return <RequirePermission permission="finance.read"><Monthly /></RequirePermission>;
}

const TONE = { paid: 'ok', overdue: 'danger', due_soon: 'warn', upcoming: 'neutral' } as const;
const LABEL = { paid: 'Paid', overdue: 'Overdue', due_soon: 'Due soon', upcoming: 'Upcoming' } as const;

function Monthly() {
  const { can } = useAdminSession();
  const canWrite = can('finance.export');
  const thisMonth = monthStart(dhakaToday());
  const [month, setMonth] = useState(thisMonth);
  const [rows, setRows] = useState<MonthlyRow[] | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sel, setSel] = useState<MonthlyRow | null>(null);          // item for pay / edit sheet
  const [edit, setEdit] = useState<{ id: string | null } | null>(null);
  const [title, setTitle] = useState(''); const [amount, setAmount] = useState(''); const [day, setDay] = useState('1'); const [cat, setCat] = useState('');
  const load = useCallback(async () => {
    setRows(null);
    const r = await rpc<MonthlyRow[]>('admin_account_monthly', { p_month: month });
    if (r.ok) setRows(r.data); else { setRows([]); setMsg({ ok: false, text: r.message }); }
    const c = await rpc<Category[]>('admin_account_categories'); if (c.ok) setCats(c.data);
  }, [month]);
  useEffect(() => { void load(); }, [load]);

  const shift = (n: number) => { const d = new Date(month + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); setMonth(d.toISOString().slice(0, 10)); };
  const active = (rows ?? []).filter((r) => r.active || r.state === 'paid');
  const due = active.reduce((s, r) => s + r.amount_paisa, 0);
  const paid = active.reduce((s, r) => s + (r.paid_paisa ?? 0), 0);
  const label = new Date(month + 'T00:00:00Z').toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  function openEdit(r: MonthlyRow | null) {
    setEdit({ id: r?.id ?? null }); setTitle(r?.title ?? ''); setAmount(r ? paisaToInput(r.amount_paisa) : ''); setDay(String(r?.due_day ?? 1));
    setCat(String(cats.find((c) => c.name === r?.category)?.id ?? cats[0]?.id ?? ''));
  }
  async function saveItem() {
    const paisa = parseTaka(amount);
    if (!title.trim() || !paisa) return setMsg({ ok: false, text: 'Enter a title and a valid amount.' });
    const r = await rpc('admin_account_monthly_save', { p_id: edit?.id ?? null, p_title: title, p_category: cat ? Number(cat) : null, p_amount: paisa, p_due_day: Number(day), p_active: true });
    if (!r.ok) return setMsg({ ok: false, text: r.message });
    setEdit(null); setMsg({ ok: true, text: 'Saved.' }); void load();
  }
  async function markPaid(r: MonthlyRow) {
    const x = await rpc('admin_account_monthly_pay', { p_item: r.id, p_month: month, p_paid_paisa: r.amount_paisa, p_paid_on: dhakaToday(), p_note: null });
    setSel(null); if (!x.ok) setMsg({ ok: false, text: x.message }); else void load();
  }
  async function undo(r: MonthlyRow) {
    const reason = window.prompt('Reason for removing the "Paid" mark?'); if (!reason || reason.trim().length < 3) return;
    const x = await rpc('admin_account_monthly_unpay', { p_item: r.id, p_month: month, p_reason: reason });
    setSel(null); if (!x.ok) setMsg({ ok: false, text: x.message }); else void load();
  }
  async function stop(r: MonthlyRow) {
    const x = await rpc('admin_account_monthly_save', { p_id: r.id, p_title: r.title, p_category: cats.find((c) => c.name === r.category)?.id ?? null, p_amount: r.amount_paisa, p_due_day: r.due_day, p_active: false });
    setSel(null); if (!x.ok) setMsg({ ok: false, text: x.message }); else void load();
  }
  return (
    <AppPage title="Monthly expenses" back="/account">
      <div className="flex items-center gap-2 rounded-xl bg-surface-2 p-1 text-sm font-semibold">
        <button type="button" className="px-3 py-1.5" onClick={() => shift(-1)} aria-label="Previous month">‹</button>
        <span className="flex-1 text-center">{label}</span>
        <button type="button" className="px-3 py-1.5 disabled:opacity-30" disabled={month >= thisMonth} onClick={() => shift(1)} aria-label="Next month">›</button>
      </div>
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'}>{msg.text}</Notice>}
      <Hero label="Paid this month" value={taka(paid)}>
        <p className="mb-2 text-xs opacity-80">of {taka(due)} · {active.filter((r) => r.state === 'paid').length} of {active.length} paid</p>
        <div className="h-2 rounded-full bg-white/25"><div className="h-2 rounded-full bg-[#6EE7B7]" style={{ width: `${due ? Math.min(100, Math.round((paid / due) * 100)) : 0}%` }} /></div>
      </Hero>
      {rows && active.length === 0 ? <Notice>No monthly expenses yet. Add one: it repeats every month.</Notice> : (
        <Group>
          {active.map((r) => (
            <Row key={r.id} title={r.title} sub={`Due on day ${r.due_day}${r.category ? ' · ' + r.category : ''}`}
              value={taka(r.amount_paisa)} trailing={<Badge tone={TONE[r.state]}>{LABEL[r.state]}</Badge>}
              onClick={canWrite ? () => setSel(r) : undefined} />
          ))}
        </Group>
      )}
      <p className="px-1 text-xs text-ink-soft">Add once, it repeats every month. Do not add per-minute costs here; they are already in Direct cost.</p>
      {canWrite && <Button variant="secondary" onClick={() => openEdit(null)}><Plus size={16} aria-hidden /> New monthly expense</Button>}
      <Sheet open={!!sel} title={sel?.title ?? ''} onClose={() => setSel(null)}>
        {sel && (sel.state === 'paid' ? <Button variant="secondary" onClick={() => void undo(sel)}>Remove “Paid” mark</Button> : <Button onClick={() => void markPaid(sel)}>Mark paid ({taka(sel.amount_paisa)})</Button>)}
        {sel && <Button variant="secondary" onClick={() => { const r = sel; setSel(null); openEdit(r); }}>Edit</Button>}
        {sel && <Button variant="secondary" onClick={() => void stop(sel)}>Stop repeating from next month</Button>}
      </Sheet>
      <Sheet open={!!edit} title={edit?.id ? 'Edit monthly expense' : 'New monthly expense'} onClose={() => setEdit(null)}>
        <Input placeholder="Title (e.g. Server)" value={title} onChange={(e) => setTitle(e.target.value)} />
        <Input inputMode="decimal" placeholder="Amount (৳)" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <Select value={cat} onChange={(e) => setCat(e.target.value)}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Select value={day} onChange={(e) => setDay(e.target.value)}>{Array.from({ length: 28 }, (_, i) => <option key={i + 1} value={i + 1}>Due on day {i + 1}</option>)}</Select>
        <Button onClick={() => void saveItem()}>Save</Button>
      </Sheet>
    </AppPage>
  );
}
