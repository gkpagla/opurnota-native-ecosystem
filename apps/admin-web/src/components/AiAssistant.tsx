'use client';

// Admin AI assistant. It never changes data by itself: it answers, writes
// auto-mode reports, and may propose one action from a fixed list that runs
// only after the admin presses Approve. Backend: Supabase edge function
// `admin-assistant` and the ai_assistant_* tables.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Loader2, Send, Trash2 } from 'lucide-react';
import { getSupabase } from '../lib/supabase';
import { Button, Card, Input, Notice, Select, Switch, Textarea } from '../ui/primitives';

type Settings = { enabled: boolean; auto_enabled: boolean; api_url: string | null };
type Job = { id: string; title: string; prompt: string; every_hours: number; enabled: boolean; last_run_at: string | null };
type Report = { id: string; title: string; content: string; ok: boolean; created_at: string };
type Proposal = { type: string; args: Record<string, string | boolean>; label: string };
type Msg = { role: 'user' | 'assistant'; content: string; proposal?: Proposal; result?: string };

const date = new Intl.DateTimeFormat('bn-BD', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' });
const errors: Record<string, string> = {
  off: 'সহকারী বন্ধ আছে।',
  not_configured: 'AI সার্ভারের ঠিকানা বা চাবি এখনো সেট হয়নি।',
  ai_failed: 'AI সার্ভার উত্তর দেয়নি, একটু পরে আবার চেষ্টা করুন।',
};

// The fixed list of actions. Each calls the same admin function the panel uses.
function run(p: Proposal) {
  const db = getSupabase();
  const a = p.args;
  switch (p.type) {
    case 'cash_reject': return db.rpc('admin_review_cash', { p_id: a.id, p_action: 'rejected' });
    case 'cash_approve_deposit': return db.rpc('admin_review_cash', { p_id: a.id, p_action: 'approved', p_method: a.method, p_ref: a.ref });
    case 'cash_mark_paid': return db.rpc('admin_review_cash', { p_id: a.id, p_action: 'paid', p_ref: a.ref });
    case 'user_verify': return db.rpc('admin_set_user_verified', { p_user_id: a.user_id, p_verified: a.value });
    case 'user_block': return db.rpc('admin_set_user_blocked', { p_user_id: a.user_id, p_blocked: a.value });
    default: return Promise.resolve({ error: new Error('unknown') });
  }
}

function Chat() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function send(event: FormEvent) {
    event.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true); setError('');
    const { data, error: failure } = await getSupabase().functions.invoke('admin-assistant', {
      body: { mode: 'chat', message, history: messages.map(({ role, content }) => ({ role, content })) },
    });
    setBusy(false);
    if (failure || !data?.reply) {
      const code = await (failure as { context?: Response } | null)?.context?.json?.()
        .then((b: { error?: string }) => b.error).catch(() => '');
      setError(errors[code ?? ''] ?? 'উত্তর পাওয়া যায়নি।');
      return;
    }
    setMessages((list) => [...list, { role: 'user', content: message }, { role: 'assistant', content: data.reply, proposal: data.proposal }]);
    setText('');
  }

  async function decide(index: number, approve: boolean) {
    const p = messages[index]?.proposal;
    if (!p) return;
    let result = 'বাদ দেওয়া হয়েছে।';
    if (approve) {
      if (!window.confirm(`এই কাজটি এখন হবে: ${p.label}। নিশ্চিত?`)) return;
      const { error: failure } = await run(p);
      result = failure ? 'কাজটি হয়নি। সংশ্লিষ্ট পাতায় যাচাই করুন।' : 'কাজটি হয়েছে।';
    }
    setMessages((list) => list.map((m, i) => (i === index ? { ...m, proposal: undefined, result: `${p.label}: ${result}` } : m)));
  }

  return <Card>
    <h2 className="font-bold">সহকারীকে জিজ্ঞেস করুন</h2>
    <div className="mt-3 grid max-h-[28rem] gap-3 overflow-y-auto">
      {!messages.length && <p className="text-sm text-ink-soft">যেমন: আজ কয়টা উত্তোলন রিকোয়েস্ট বাকি?</p>}
      {messages.map((m, i) => <div key={i} className={m.role === 'user' ? 'ml-8' : 'mr-8'}>
        <p className={`whitespace-pre-wrap rounded-xl border border-line p-3 text-sm ${m.role === 'user' ? 'bg-primary/10' : 'bg-surface-2'}`}>{m.content}</p>
        {m.proposal && <div className="mt-2 grid gap-2">
          <Notice tone="warn" title="প্রস্তাব">{m.proposal.label}</Notice>
          <div className="flex gap-2">
            <Button onClick={() => void decide(i, true)}>Approve</Button>
            <Button variant="secondary" onClick={() => void decide(i, false)}>বাদ দিন</Button>
          </div>
        </div>}
        {m.result && <p role="status" className="mt-2 text-sm text-ink-soft">{m.result}</p>}
      </div>)}
    </div>
    {error && <div className="mt-2"><Notice tone="danger">{error}</Notice></div>}
    <form onSubmit={send} className="mt-3 flex gap-2">
      <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder="প্রশ্ন লিখুন…" aria-label="প্রশ্ন" className="min-w-0 flex-1" />
      <Button type="submit" disabled={busy} aria-label="পাঠান">{busy ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}</Button>
    </form>
  </Card>;
}

function AutoJobs() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const db = getSupabase();
    const [j, r] = await Promise.all([
      db.from('ai_assistant_jobs').select('id, title, prompt, every_hours, enabled, last_run_at').order('created_at'),
      db.from('ai_assistant_reports').select('id, title, content, ok, created_at').order('created_at', { ascending: false }).limit(20),
    ]);
    setError(j.error || r.error ? 'তালিকা লোড হয়নি।' : '');
    setJobs((j.data ?? []) as Job[]); setReports((r.data ?? []) as Report[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const db = getSupabase();
    const { data: { user } } = await db.auth.getUser();
    const { error: failure } = await db.from('ai_assistant_jobs').insert({
      title: String(fields.get('title')).trim(), prompt: String(fields.get('prompt')).trim(),
      every_hours: Number(fields.get('every_hours')), created_by: user?.id,
    });
    if (failure) { setError('কাজ যোগ হয়নি।'); return; }
    form.reset(); void load();
  }
  async function toggle(job: Job) {
    const { error: failure } = await getSupabase().from('ai_assistant_jobs').update({ enabled: !job.enabled }).eq('id', job.id);
    if (failure) setError('বদলানো যায়নি।'); else void load();
  }
  async function remove(job: Job) {
    if (!window.confirm(`"${job.title}" কাজটি মুছবেন?`)) return;
    const { error: failure } = await getSupabase().from('ai_assistant_jobs').delete().eq('id', job.id);
    if (failure) setError('মোছা যায়নি।'); else void load();
  }

  return <Card className="grid gap-4">
    <div>
      <h2 className="font-bold">অটো কাজ</h2>
      <p className="text-sm text-ink-soft">সহকারী এগুলো নিজে সময়মতো চালিয়ে শুধু রিপোর্ট লিখবে, কিছু বদলাবে না।</p>
    </div>
    {error && <Notice tone="danger">{error}</Notice>}
    <ul className="grid gap-2">{jobs.map((job) => <li key={job.id} className="flex items-start justify-between gap-3 rounded-xl border border-line p-3 text-sm">
      <div className="min-w-0"><p className="font-semibold">{job.title} · প্রতি {job.every_hours} ঘণ্টায়</p><p className="text-ink-soft">{job.prompt}</p>
        {job.last_run_at && <p className="text-xs text-ink-soft">শেষ চলেছে: {date.format(new Date(job.last_run_at))}</p>}</div>
      <div className="flex shrink-0 items-center gap-2">
        <Switch label={`${job.title} চালু`} checked={job.enabled} onChange={() => void toggle(job)} />
        <Button variant="ghost" aria-label="মুছুন" onClick={() => void remove(job)}><Trash2 size={16} /></Button>
      </div>
    </li>)}</ul>
    <form onSubmit={add} className="grid gap-2 sm:grid-cols-[1fr_10rem]">
      <Input name="title" required maxLength={80} placeholder="কাজের নাম (যেমন: উত্তোলন চেক)" />
      <Select name="every_hours" defaultValue="6" aria-label="কত ঘণ্টা পরপর">
        {[1, 2, 3, 6, 12, 24].map((h) => <option key={h} value={h}>প্রতি {h} ঘণ্টা</option>)}
      </Select>
      <Textarea name="prompt" required maxLength={2000} rows={2} placeholder="কী দেখে রিপোর্ট দেবে (যেমন: বাকি উত্তোলন আর খোলা রিপোর্টের সংখ্যা বলো)" className="sm:col-span-2" />
      <Button type="submit" className="sm:col-span-2">কাজ যোগ করুন</Button>
    </form>
    <div>
      <h3 className="font-semibold">রিপোর্ট</h3>
      {!reports.length ? <p className="text-sm text-ink-soft">এখনো কোনো রিপোর্ট নেই।</p>
        : <ul className="mt-2 grid gap-2">{reports.map((r) => <li key={r.id} className="rounded-xl border border-line p-3 text-sm">
          <p className="font-semibold">{r.title} · {date.format(new Date(r.created_at))}{!r.ok && ' · ব্যর্থ'}</p>
          <p className="whitespace-pre-wrap">{r.content}</p>
        </li>)}</ul>}
    </div>
  </Card>;
}

export function AiAssistant() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [removed, setRemoved] = useState(false);

  useEffect(() => {
    void getSupabase().from('ai_assistant_settings').select('enabled, auto_enabled, api_url').single().then(({ data, error: failure }) => {
      if (failure || !data) { setError('সহকারী চালু নেই বা মুছে ফেলা হয়েছে।'); return; }
      setSettings(data as Settings); setUrl((data as Settings).api_url ?? '');
    });
  }, []);

  async function save(patch: Partial<Settings>) {
    const db = getSupabase();
    const { data: { user } } = await db.auth.getUser();
    const { data, error: failure } = await db.from('ai_assistant_settings')
      .update({ ...patch, updated_at: new Date().toISOString(), updated_by: user?.id }).eq('id', true)
      .select('enabled, auto_enabled, api_url').single();
    if (failure || !data) { setError('সেভ হয়নি।'); return; }
    setError(''); setSettings(data as Settings);
  }

  async function uninstall() {
    const typed = window.prompt('পুরো AI সহকারী (সেটিংস, অটো কাজ, রিপোর্ট) ডেটাবেস থেকে চিরতরে মুছে যাবে। নিশ্চিত হলে DELETE লিখুন।');
    if (typed !== 'DELETE') return;
    const { error: failure } = await getSupabase().rpc('ai_assistant_uninstall', { p_confirm: 'DELETE' });
    if (failure) { setError('মোছা যায়নি।'); return; }
    setRemoved(true);
  }

  if (removed) return <Notice tone="ok">AI সহকারী ডেটাবেস থেকে মুছে ফেলা হয়েছে।</Notice>;
  if (!settings) return error ? <Notice tone="danger">{error}</Notice> : <p role="status" className="text-sm text-ink-soft">লোড হচ্ছে…</p>;

  return <div className="grid max-w-3xl gap-4">
    <Notice tone="warn">সহকারী নিজে কিছু বদলায় না। আপনি বললে একটা প্রস্তাব দেয়; আপনি Approve চাপলেই কাজটি হয়। এটা সংখ্যা আর বাকি রিকোয়েস্টের পরিমাণ দেখে, কারো নাম-নম্বর পাঠায় না। অটো মোড শুধু রিপোর্ট লেখে।</Notice>
    {error && <Notice tone="danger">{error}</Notice>}
    <Card className="grid gap-3 sm:grid-cols-2">
      <div className="flex items-center justify-between gap-3"><span className="font-semibold">AI সহকারী চালু</span>
        <Switch label="AI সহকারী চালু" checked={settings.enabled} onChange={(enabled) => void save(enabled ? { enabled } : { enabled, auto_enabled: false })} /></div>
      <div className="flex items-center justify-between gap-3"><span className="font-semibold">অটো মোড চালু</span>
        <Switch label="অটো মোড চালু" checked={settings.auto_enabled} disabled={!settings.enabled} onChange={(auto_enabled) => void save({ auto_enabled })} /></div>
      <form onSubmit={(e) => { e.preventDefault(); void save({ api_url: url.trim().replace(/\/+$/, '') || null }); }} className="flex gap-2 sm:col-span-2">
        <Input value={url} onChange={(e) => setUrl(e.target.value)} type="url" pattern="https://[^/?#]+" placeholder="https://opurnota-freellmapi-s57r.onrender.com"
          aria-label="AI সার্ভারের ঠিকানা" className="min-w-0 flex-1" />
        <Button type="submit" variant="secondary">সেভ</Button>
      </form>
    </Card>
    {settings.enabled && <Chat />}
    {settings.enabled && <AutoJobs />}
    <Card>
      <h2 className="font-bold">পুরো সহকারী মুছুন</h2>
      <p className="mt-1 text-sm text-ink-soft">সহকারীর সব সেটিংস, অটো কাজ আর রিপোর্ট ডেটাবেস থেকে মুছে যাবে। অ্যাপের অন্য কোনো ডেটা বদলাবে না।</p>
      <Button variant="danger" className="mt-3" onClick={() => void uninstall()}>মুছে ফেলুন</Button>
    </Card>
  </div>;
}
