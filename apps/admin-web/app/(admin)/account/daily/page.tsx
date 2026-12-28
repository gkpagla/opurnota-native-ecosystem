'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { RequirePermission } from '@/src/components/AdminShell';
import { AppPage, Group, Row, Sheet } from '@/src/components/AccountParts';
import { rpc, type Category, type DailyRow } from '@/src/lib/account';
import { addDays, dhakaToday, monthStart } from '@/src/lib/finance';
import { parseTaka, taka } from '@/src/lib/format';
import { useAdminSession } from '@/src/lib/admin-session';
import { getSupabase } from '@/src/lib/supabase';
import { Button, Input, Notice, cx } from '@/src/ui/primitives';

export default function Page() {
  return <RequirePermission permission="finance.read"><Daily /></RequirePermission>;
}

function Daily() {
  const { can } = useAdminSession();
  const canWrite = can('finance.export');
  const today = dhakaToday();
  const [rows, setRows] = useState<DailyRow[] | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [amount, setAmount] = useState(''); const [cat, setCat] = useState<number | null>(null);
  const [note, setNote] = useState(''); const [file, setFile] = useState<File | null>(null); const [on, setOn] = useState(today); const [newCat, setNewCat] = useState('');
  const load = useCallback(async () => {
    const r = await rpc<DailyRow[]>('admin_account_daily', { p_from: addDays(monthStart(today), -31), p_to: today });
    if (r.ok) setRows(r.data); else { setRows([]); setMsg({ ok: false, text: r.message }); }
    const c = await rpc<Category[]>('admin_account_categories'); if (c.ok) setCats(c.data);
  }, [today]);
  useEffect(() => { void load(); }, [load]);

  async function save() {
    const paisa = parseTaka(amount);
    if (!paisa || paisa <= 0) return setMsg({ ok: false, text: 'Enter a valid amount.' });
    let billPath: string | null = null;
    if (file) {
      const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : file.type === 'image/jpeg' ? 'jpg' : '';
      if (!ext || file.size > 5 * 1024 * 1024) return setMsg({ ok: false, text: 'Bill photo must be a JPG, PNG or WebP under 5 MB.' });
      billPath = `daily/${crypto.randomUUID()}.${ext}`;
      const up = await getSupabase().storage.from('account-bills').upload(billPath, file, { contentType: file.type });
      if (up.error) return setMsg({ ok: false, text: 'Could not upload the bill photo: ' + up.error.message });
    }
    const r = await rpc('admin_account_daily_add', { p_on: on, p_amount: paisa, p_category: cat, p_note: note, p_bill_path: billPath });
    if (!r.ok) return setMsg({ ok: false, text: r.message });
    setOpen(false); setAmount(''); setNote(''); setFile(null); setMsg({ ok: true, text: 'Expense saved.' }); void load();
  }
  async function addCat() {
    if (!newCat.trim()) return;
    const r = await rpc<number>('admin_account_category_add', { p_name: newCat });
    if (r.ok) { setNewCat(''); setCat(r.data); void load(); } else setMsg({ ok: false, text: r.message });
  }
  async function viewBill(path: string) {
    const { data } = await getSupabase().storage.from('account-bills').createSignedUrl(path, 60);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener');
    else setMsg({ ok: false, text: 'Could not open the bill photo.' });
  }
  async function remove(id: string) {
    const reason = window.prompt('Reason for deleting this expense?');
    if (!reason || reason.trim().length < 3) return;
    const r = await rpc('admin_account_daily_delete', { p_id: id, p_reason: reason });
    if (r.ok) void load(); else setMsg({ ok: false, text: r.message });
  }
  const total = (rows ?? []).reduce((s, r) => s + r.amount_paisa, 0);
  return (
    <AppPage title="Daily expenses" back="/account">
      {msg && <Notice tone={msg.ok ? 'ok' : 'danger'}>{msg.text}</Notice>}
      <p className="px-1 text-xs text-ink-soft">Last 2 months · total {taka(total)}</p>
      {rows && rows.length === 0 ? <Notice>No daily expenses yet.</Notice> : (
        <Group>
          {(rows ?? []).map((r) => (
            <Row key={r.id} title={r.note || r.category || 'Expense'} sub={`${r.spent_on}${r.category ? ' · ' + r.category : ''}`} value={taka(r.amount_paisa)}
              trailing={<span className="flex gap-3">{r.bill_path && <button type="button" className="text-xs text-primary-ink" onClick={() => void viewBill(r.bill_path!)}>Bill</button>}{canWrite && <button type="button" className="text-xs text-danger-ink" onClick={() => void remove(r.id)}>Delete</button>}</span>} />
          ))}
        </Group>
      )}
      {canWrite && <button type="button" onClick={() => setOpen(true)} className="fixed bottom-5 right-5 z-30 inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-3 text-sm font-bold text-on-primary shadow-lg"><Plus size={16} /> Add expense</button>}
      <Sheet open={open} title="Add daily expense" onClose={() => setOpen(false)}>
        <Input inputMode="decimal" placeholder="Amount (৳)" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <div className="flex flex-wrap gap-1.5">
          {cats.map((c) => <button key={c.id} type="button" onClick={() => setCat(c.id)} className={cx('rounded-full border px-3 py-1 text-xs font-semibold', cat === c.id ? 'border-primary bg-primary text-on-primary' : 'border-line text-ink')}>{c.name}</button>)}
        </div>
        <div className="flex gap-2"><Input placeholder="New category" value={newCat} onChange={(e) => setNewCat(e.target.value)} /><Button variant="secondary" onClick={() => void addCat()}>Add</Button></div>
        <Input placeholder="Note" value={note} onChange={(e) => setNote(e.target.value)} />
        <Input type="date" max={today} value={on} onChange={(e) => setOn(e.target.value)} />
        <label className="grid gap-1 text-xs font-semibold text-ink-soft">Bill photo (optional)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm font-normal text-ink" /></label>
        <Button onClick={() => void save()}>Save expense</Button>
      </Sheet>
    </AppPage>
  );
}
