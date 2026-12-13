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
      setError(result.state === 'missing' ? 'Policy RPC ei project-e nei. V3 migration 008 apply korun.' : policyError(result.message));
      return;
    }
    setMessage({
      tone: 'ok',
      text: pending.kind === 'save'
        ? `Draft version ${String(result.data)} save hoyeche. Ekhono live hoyni; check kore Publish chapun.`
        : `Version ${pending.version} publish hoyeche. Website ar app-e ei lekha dekhabe; user-ra 7 din por abar agree korte bolbe.`,
    });
    setPending(null);
    await load();
    if (pending.kind === 'save' && typeof result.data === 'number') setSelected(result.data);
  }

  const docLabel = POLICY_DOCS.find((d) => d.doc === doc)?.label ?? doc;

  return (
    <>
      <PageHeader
        title="Terms & Policies"
        description="Terms, Privacy, Refund ar Community policy-r lekha ekhane edit korun. Protiti save notun version banay. Publish korle website ar app-e dekhabe. Shob change-e karon lage, audit log-e jay."
      />
      <div className="grid gap-4">
        {missing && <Notice tone="warn">Policy RPC (v3_admin_policies) ei project-e nei. V3 sandbox migration 008 apply korun.</Notice>}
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
              <h2 className="text-base font-bold">{docLabel}{current ? ` · version ${current.version}` : ''}</h2>
              {current && (
                current.is_demo ? <Badge tone="warn">DEMO · lawyer text na</Badge>
                  : current.is_live ? <Badge tone="ok">Live</Badge>
                  : current.published_at ? <Badge tone="neutral">Puraton</Badge>
                  : <Badge tone="primary">Draft</Badge>
              )}
            </div>
            {stillDemo && (
              <Notice tone="warn" title="Eta demo lekha">
                Demo version kokhono publish hoy na. Lawyer-er dewa lekha niche paste korun (upore-r &quot;ডেমো খসড়া&quot; line muche), title theke &quot;(ডেমো)&quot; bad din, tarpor Save, tarpor Publish.
              </Notice>
            )}
            <Field label="Title (Bangla)" hint={`${title.length}/200`}>
              <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label="Lekha" hint={`${body.length.toLocaleString('en-US')}/100,000 · faka line = notun paragraph`}>
              {preview ? (
                <div className="max-h-[60vh] space-y-3 overflow-auto rounded-xl border border-line p-4 text-sm leading-relaxed">
                  {body.split(/\n{2,}/).map((p, i) => <p key={i} className="whitespace-pre-line">{p}</p>)}
                </div>
              ) : (
                <Textarea rows={18} value={body} maxLength={100000} onChange={(e) => setBody(e.target.value)} />
              )}
            </Field>
            <fieldset className="flex flex-wrap gap-4 text-sm">
              <legend className="mb-1 font-semibold">Kader jonno</legend>
              {(['a', 'b'] as const).map((role) => (
                <label key={role} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-[rgb(var(--primary))]"
                    checked={audience.includes(role)}
                    onChange={(e) => setAudience((a) => (e.target.checked ? [...new Set([...a, role])] : a.filter((r) => r !== role)))}
                  />
                  {role === 'a' ? 'Guest' : 'Listener'}
                </label>
              ))}
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setPreview((p) => !p)}>{preview ? 'Edit' : 'Preview'}</Button>
              <Button
                disabled={!title.trim() || !body.trim() || audience.length === 0 || (!changed && !!current)}
                onClick={() => setPending({ kind: 'save', doc, title: title.trim(), body, audience })}
              >
                Notun draft save korun
              </Button>
              {current && !current.published_at && !current.is_demo && !changed && (
                <Button variant="danger" onClick={() => setPending({ kind: 'publish', doc, version: current.version, title: current.title_bn })}>
                  Version {current.version} publish korun
                </Button>
              )}
            </div>
            {changed && current && <p className="text-xs text-ink-soft">Change ache. Publish korar age notun draft save korun.</p>}
          </Card>

          <Card className="grid content-start gap-3">
            <h2 className="text-base font-bold">Version</h2>
            <p className="text-sm text-ink-soft">Ekhon live: <strong>{live ? `version ${live.version}` : 'kono version publish hoyni (website-e demo dekhay)'}</strong></p>
            {rows === null ? <p role="status" className="text-sm text-ink-soft">Load hocche…</p>
              : versions.length === 0 ? <EmptyState>Ekhono kono version nei.</EmptyState>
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
                          {v.is_demo ? <Badge tone="warn">Demo</Badge> : v.is_live ? <Badge tone="ok">Live</Badge> : v.published_at ? <Badge tone="neutral">Puraton</Badge> : <Badge tone="primary">Draft</Badge>}
                        </span>
                        <span className="truncate">{v.title_bn}</span>
                        <span className="text-xs text-ink-soft">
                          {v.published_at ? `Publish: ${dhakaTime(v.published_at)}` : `Save: ${dhakaTime(v.created_at)}`} · {v.body_chars.toLocaleString('en-US')} okkhor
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
        title={pending?.kind === 'publish' ? 'Publish confirm korun' : 'Draft save confirm korun'}
        confirmLabel={pending?.kind === 'publish' ? 'Publish' : 'Save'}
        danger={pending?.kind === 'publish'}
        summary={pending && (pending.kind === 'publish'
          ? <p><strong>{docLabel} v{pending.version}</strong> live hobe. Website ar app-e ei lekha dekhabe, ar user-der 7 din por abar agree korte bolbe.</p>
          : <p><strong>{docLabel}</strong>-er notun draft version save hobe. Publish na kora porjonto keu dekhbe na.</p>)}
        busy={busy}
        error={error}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => { setPending(null); setError(''); }}
      />
    </>
  );
}
