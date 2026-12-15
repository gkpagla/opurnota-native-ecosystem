'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { dhakaTime } from '@/src/lib/format';
import {
  loadPolicies,
  loadPolicyVersion,
  policyError,
  POLICY_DOCS,
  publishVersion,
  saveDraft,
  type Audience,
  type PolicyDoc,
  type PolicyVersionRow,
} from '@/src/lib/policies';
import { Badge, Button, Card, cx, EmptyState, Field, Input, Notice, PageHeader, Textarea } from '@/src/ui/primitives';
import { ReasonDialog } from '@/src/ui/ReasonDialog';

type Pending =
  | { kind: 'save'; doc: PolicyDoc; title: string; body: string; audience: Audience[] }
  | { kind: 'publish'; doc: PolicyDoc; version: number; title: string };

export default function PoliciesPage() {
  return (
    <RequirePermission permission="settings.manage">
      <Policies />
    </RequirePermission>
  );
}

function Policies() {
  const [doc, setDoc] = useState<PolicyDoc>('terms');
  const [rows, setRows] = useState<PolicyVersionRow[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState<Audience[]>(['a', 'b']);
  const [loadedText, setLoadedText] = useState({ title: '', body: '' });
  const [preview, setPreview] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const load = useCallback(async () => {
    const result = await loadPolicies();
    if (result.state === 'missing') { setMissing(true); setRows([]); return; }
    if (result.state === 'error') { setMessage({ tone: 'danger', text: policyError(result.message) }); setRows([]); return; }
    setRows(result.data);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const versions = useMemo(() => (rows ?? []).filter((r) => r.doc === doc), [rows, doc]);
  const live = versions.find((r) => r.is_live) ?? null;

  // Open the newest version of the chosen document in the editor.
  useEffect(() => {
    if (rows === null) return;
    setSelected(versions[0]?.version ?? null);
  }, [doc, rows]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (selected === null) { setTitle(''); setBody(''); setLoadedText({ title: '', body: '' }); return; }
    let active = true;
    void loadPolicyVersion(doc, selected).then((result) => {
      if (!active || result.state !== 'ok' || !result.data) return;
      setTitle(result.data.title_bn);
      setBody(result.data.body_bn);
      setAudience(result.data.audience);
      setLoadedText({ title: result.data.title_bn, body: result.data.body_bn });
    });
    return () => { active = false; };
  }, [doc, selected]);

  const current = versions.find((v) => v.version === selected) ?? null;
  const changed = title !== loadedText.title || body !== loadedText.body;
  const stillDemo = body.trimStart().startsWith('ডেমো খসড়া');

  async function confirm(reason: string) {
    if (!pending) return;
    setBusy(true);
    setError('');
    const result = pending.kind === 'save'
      ? await saveDraft(pending.doc, pending.title, pending.body, pending.audience, reason)
      : await publishVersion(pending.doc, pending.version, reason);
    setBusy(false);
    if (result.state !== 'ok') {
      setError(result.state === 'missing' ? 'এই প্রকল্পে নীতির RPC নেই। V3 মাইগ্রেশন 008 প্রয়োগ করুন।' : policyError(result.message));
      return;
    }
    setMessage({
      tone: 'ok',
      text: pending.kind === 'save'
        ? `খসড়া সংস্করণ ${String(result.data)} সংরক্ষিত হয়েছে. এখনও লাইভ হয়নি; check করে প্রকাশ করুন chapun.`
        : `সংস্করণ ${pending.version} প্রকাশ করুন হয়েছে. ওয়েবসাইট আর অ্যাপে এই লেখা দেখাবে; ব্যবহারকারী-ra 7 দিন পর আবার সম্মতি করতে বলবে.`,
    });
    setPending(null);
    await load();
    if (pending.kind === 'save' && typeof result.data === 'number') setSelected(result.data);
  }

  const docLabel = POLICY_DOCS.find((d) => d.doc === doc)?.label ?? doc;

  return (
    <>
      <PageHeader
        title="শর্তাবলি ও নীতিমালা"
        description="শর্তাবলি, গোপনীয়তা, টাকা ফেরত ও কমিউনিটি নীতির লেখা সম্পাদনা করুন। প্রতিবার সংরক্ষণে নতুন সংস্করণ তৈরি হয়। প্রকাশের পর ওয়েবসাইট ও অ্যাপে দেখা যায়। পরিবর্তনের কারণ নিরীক্ষা লগে লেখা হয়।"
      />
      <div className="grid gap-4">
        {missing && <Notice tone="warn">নীতি RPC (v3_admin_policies) এই project-এ নেই. V3 পরীক্ষামূলক পরিবেশ মাইগ্রেশন 008 প্রয়োগ করুন.</Notice>}
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        <div className="flex flex-wrap gap-2" role="tablist">
          {POLICY_DOCS.map((d) => (
            <button
              key={d.doc}
              type="button"
              role="tab"
              aria-selected={doc === d.doc}
              onClick={() => { setDoc(d.doc); setMessage(null); setPreview(false); }}
              className={cx('rounded-xl px-3 py-2 text-sm font-semibold', doc === d.doc ? 'bg-primary text-on-primary' : 'bg-surface-2 text-ink-soft')}
            >
              {d.label}
            </button>
          ))}
        </div>

        <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
          <Card className="grid content-start gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold">{docLabel}{current ? ` · সংস্করণ ${current.version}` : ''}</h2>
              {current && (
                current.is_demo ? <Badge tone="warn">নমুনা · lawyer text না</Badge>
                  : current.is_live ? <Badge tone="ok">লাইভ</Badge>
                  : current.published_at ? <Badge tone="neutral">পুরোনো</Badge>
                  : <Badge tone="primary">খসড়া</Badge>
              )}
            </div>
            {stillDemo && (
              <Notice tone="warn" title="এটি নমুনা লেখা">
                নমুনা সংস্করণ প্রকাশ করা হয় না। আইনজীবীর দেওয়া লেখা নিচে বসান। উপরের “ডেমো খসড়া” লাইন ও শিরোনামের “(ডেমো)” বাদ দিয়ে সংরক্ষণ করুন, তারপর প্রকাশ করুন।
              </Notice>
            )}
            <Field label="শিরোনাম (বাংলা)" hint={`${title.length}/200`}>
              <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label="লেখা" hint={`${body.length.toLocaleString('en-US')}/100,000 · faka line = নতুন paragraph`}>
              {preview ? (
                <div className="max-h-[60vh] space-y-3 overflow-auto rounded-xl border border-line p-4 text-sm leading-relaxed">
                  {body.split(/\n{2,}/).map((p, i) => <p key={i} className="whitespace-pre-line">{p}</p>)}
                </div>
              ) : (
                <Textarea rows={18} value={body} maxLength={100000} onChange={(e) => setBody(e.target.value)} />
              )}
            </Field>
            <fieldset className="flex flex-wrap gap-4 text-sm">
              <legend className="mb-1 font-semibold">কাদের জন্য</legend>
              {(['a', 'b'] as const).map((role) => (
                <label key={role} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-[rgb(var(--primary))]"
                    checked={audience.includes(role)}
                    onChange={(e) => setAudience((a) => (e.target.checked ? [...new Set([...a, role])] : a.filter((r) => r !== role)))}
                  />
                  {role === 'a' ? "অতিথি" : "শ্রোতা"}
                </label>
              ))}
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setPreview((p) => !p)}>{preview ? 'Edit' : "প্রাক্‌দর্শন"}</Button>
              <Button
                disabled={!title.trim() || !body.trim() || audience.length === 0 || (!changed && !!current)}
                onClick={() => setPending({ kind: 'save', doc, title: title.trim(), body, audience })}
              >
                নতুন খসড়া সংরক্ষণ করুন
              </Button>
              {current && !current.published_at && !current.is_demo && !changed && (
                <Button variant="danger" onClick={() => setPending({ kind: 'publish', doc, version: current.version, title: current.title_bn })}>
                  সংস্করণ {current.version} প্রকাশ করুন
                </Button>
              )}
            </div>
            {changed && current && <p className="text-xs text-ink-soft">পরিবর্তন আছে. প্রকাশ করুন করার আগে নতুন খসড়া সংরক্ষণ করুন.</p>}
          </Card>

          <Card className="grid content-start gap-3">
            <h2 className="text-base font-bold">সংস্করণ</h2>
            <p className="text-sm text-ink-soft">এখন লাইভ: <strong>{live ? `সংস্করণ ${live.version}` : "কোনো সংস্করণ প্রকাশ করুন হয়নি (ওয়েবসাইট-এ নমুনা দেখায়)"}</strong></p>
            {rows === null ? <p role="status" className="text-sm text-ink-soft">লোড হচ্ছে…</p>
              : versions.length === 0 ? <EmptyState>এখনও কোনো সংস্করণ নেই.</EmptyState>
              : (
                <ul className="grid gap-2">
                  {versions.map((v) => (
                    <li key={v.version}>
                      <button
                        type="button"
                        onClick={() => { setSelected(v.version); setPreview(false); }}
                        className={cx('grid w-full gap-1 rounded-xl border p-3 text-left text-sm', v.version === selected ? 'border-primary' : 'border-line')}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <strong>v{v.version}</strong>
                          {v.is_demo ? <Badge tone="warn">নমুনা</Badge> : v.is_live ? <Badge tone="ok">লাইভ</Badge> : v.published_at ? <Badge tone="neutral">পুরোনো</Badge> : <Badge tone="primary">খসড়া</Badge>}
                        </span>
                        <span className="truncate">{v.title_bn}</span>
                        <span className="text-xs text-ink-soft">
                          {v.published_at ? `প্রকাশ করুন: ${dhakaTime(v.published_at)}` : `সংরক্ষণ: ${dhakaTime(v.created_at)}`} · {v.body_chars.toLocaleString('en-US')} অক্ষর
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          </Card>
        </div>
      </div>
      <ReasonDialog
        open={pending !== null}
        title={pending?.kind === 'publish' ? "প্রকাশ করুন নিশ্চিত করুন" : "খসড়া সংরক্ষণ নিশ্চিত করুন"}
        confirmLabel={pending?.kind === 'publish' ? "প্রকাশ করুন" : "সংরক্ষণ"}
        danger={pending?.kind === 'publish'}
        summary={pending && (pending.kind === 'publish'
          ? <p><strong>{docLabel} v{pending.version}</strong> লাইভ হবে. ওয়েবসাইট আর অ্যাপে এই লেখা দেখাবে, আর ব্যবহারকারীদের 7 দিন পর আবার সম্মতি করতে বলবে.</p>
          : <p><strong>{docLabel}</strong>-er নতুন খসড়া সংস্করণ সংরক্ষণ হবে. প্রকাশ করুন না করা পর্যন্ত কেউ দেখবে না.</p>)}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}
