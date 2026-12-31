'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { RequirePermission } from '@/src/components/AdminShell';
import { Button, Card, Field, Input, Notice, PageHeader } from '@/src/ui/primitives';
import { activateAgoraAccount, disableAgora, listAgoraAccounts, loadAgora, renameAgoraAccount, saveAgora, type AgoraAccount, type AgoraSettings } from '@/src/lib/agora';

const HEX32 = /^[0-9a-fA-F]{32}$/;

export default function AgoraPage() {
  return <RequirePermission permission="settings.manage"><Agora /></RequirePermission>;
}

function Agora() {
  const [settings, setSettings] = useState<AgoraSettings | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [appId, setAppId] = useState('');
  const [certificate, setCertificate] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [accounts, setAccounts] = useState<AgoraAccount[]>([]);
  const [switchTo, setSwitchTo] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [labelText, setLabelText] = useState('');
  const refreshAccounts = () => listAgoraAccounts().then(setAccounts).catch(() => setAccounts([]));
  async function activate(appId: string) {
    if (busy) return;
    setBusy(true); setNote(null);
    try {
      await activateAgoraAccount(appId);
      setSwitchTo(null);
      setSettings(await loadAgora());
      await refreshAccounts();
      setNote({ tone: 'ok', text: 'Switched. New sessions use this account. Sessions already running finish on the old one.' });
    } catch {
      setNote({ tone: 'danger', text: 'Could not switch. Nothing changed.' });
    } finally { setBusy(false); }
  }
  async function rename(appId: string) {
    if (busy) return;
    setBusy(true);
    try { await renameAgoraAccount(appId, labelText); setRenaming(null); await refreshAccounts(); }
    catch { setNote({ tone: 'danger', text: 'Could not save the name.' }); }
    finally { setBusy(false); }
  }
  const [note, setNote] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  useEffect(() => {
    loadAgora()
      .then((s) => { setSettings(s); setReady(true); void refreshAccounts(); })
      .catch(() => setNote({ tone: 'danger', text: 'Could not load Agora settings.' }));
  }, []);

  const valid = HEX32.test(appId.trim()) && HEX32.test(certificate.trim());

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    if (!confirming) { setConfirming(true); return; }
    setBusy(true);
    setNote(null);
    try {
      setSettings(await saveAgora(appId, certificate));
      void refreshAccounts();
      setAppId('');
      setCertificate('');
      setNote({ tone: 'ok', text: 'Saved. New sessions use this Agora account. Sessions already running finish on the old one.' });
    } catch {
      setNote({ tone: 'danger', text: 'Not saved. Check the App ID and Certificate.' });
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  async function disable() {
    if (busy || !window.confirm('Send new sessions back to WebRTC?')) return;
    setBusy(true);
    try {
      setSettings(await disableAgora());
      setNote({ tone: 'ok', text: 'New sessions now use WebRTC.' });
    } catch {
      setNote({ tone: 'danger', text: 'Could not switch to WebRTC.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Agora settings" description="Change the Agora account for sessions. The server, live web and both apps pick it up automatically; nothing else needs changing." />
      <div className="grid max-w-xl gap-4">
        {note && <Notice tone={note.tone}>{note.text}</Notice>}
        <Card className="grid gap-3">
          <h2 className="text-base font-bold">Active account</h2>
          <p className="text-sm text-ink-soft">
            {!ready ? 'Loading…' : settings
              ? <>App ID <code>{settings.app_id}</code> · since {new Date(settings.activated_at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })}</>
              : 'Agora is not configured (sessions use WebRTC).'}
          </p>
          {settings && <div><Button variant="secondary" disabled={busy} onClick={() => void disable()}>Switch back to WebRTC</Button></div>}
        </Card>
        {accounts.length > 0 && (
          <Card className="grid gap-3">
            <h2 className="text-base font-bold">Saved accounts</h2>
            {accounts.map((a) => (
              <div key={a.app_id} className="grid gap-2 rounded-xl border border-line p-3">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-sm">{a.label}</strong>
                  <span className="text-xs">{a.is_active ? '🟢 Active' : '⚪ Inactive'}</span>
                </div>
                <p className="text-xs text-ink-soft"><code>{a.app_id.slice(0, 5)}…</code> · saved {new Date(a.saved_at).toLocaleDateString('en-GB', { timeZone: 'Asia/Dhaka' })}</p>
                {renaming === a.app_id ? (
                  <div className="grid gap-2">
                    <Input value={labelText} maxLength={40} onChange={(e) => setLabelText(e.target.value)} />
                    <div className="flex gap-2">
                      <Button disabled={busy} onClick={() => void rename(a.app_id)}>Save name</Button>
                      <Button variant="secondary" onClick={() => setRenaming(null)}>Cancel</Button>
                    </div>
                  </div>
                ) : switchTo === a.app_id ? (
                  <div className="grid gap-2">
                    <Notice tone="danger">Every new call will use “{a.label}”. Press again to confirm.</Notice>
                    <div className="flex gap-2">
                      <Button variant="danger" disabled={busy} onClick={() => void activate(a.app_id)}>Confirm and activate</Button>
                      <Button variant="secondary" onClick={() => setSwitchTo(null)}>Cancel</Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    {!a.is_active && <Button disabled={busy} onClick={() => setSwitchTo(a.app_id)}>Active korun</Button>}
                    <Button variant="secondary" onClick={() => { setRenaming(a.app_id); setLabelText(a.label); }}>Rename</Button>
                  </div>
                )}
              </div>
            ))}
          </Card>
        )}
        <Card>
          <form onSubmit={save} className="grid gap-3">
            <h2 className="text-base font-bold">Set a new account</h2>
            <Field label="App ID" hint="32 characters (0-9, a-f)">
              <Input value={appId} maxLength={32} autoComplete="off" onChange={(e) => { setAppId(e.target.value); setConfirming(false); }} />
            </Field>
            <Field label="App Certificate" hint="Secret. Saved encrypted and never shown again.">
              <Input type="password" value={certificate} maxLength={32} autoComplete="new-password" onChange={(e) => { setCertificate(e.target.value); setConfirming(false); }} />
            </Field>
            {confirming && <Notice tone="danger">Every new session will use this account. Press again to confirm.</Notice>}
            <div>
              <Button type="submit" variant={confirming ? 'danger' : 'primary'} disabled={!ready || !valid || busy}>
                {confirming ? 'Confirm and activate' : 'Save and activate'}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </>
  );
}
