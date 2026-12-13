'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { useAdminSession } from '@/src/lib/admin-session';
import { adminEnvironment, getSupabase, isSupabaseConfigured } from '@/src/lib/supabase';
import { Badge, Button, Field, Input, Notice } from '@/src/ui/primitives';
import { ThemeToggle } from '@/src/ui/theme';

/**
 * Same sign-in as the live admin: email + password, then a TOTP authenticator (MFA, aal2).
 * public.is_admin() refuses any admin session without aal2.
 */
export default function LoginPage() {
  const router = useRouter();
  const { status, signOut, refresh } = useAdminSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [factorId, setFactorId] = useState('');
  const [setup, setSetup] = useState<{ id: string; secret: string } | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (status === 'ready') router.replace('/');
  }, [status, router]);

  useEffect(() => {
    if (status !== 'needs_mfa') return;
    let active = true;
    void getSupabase().auth.mfa.listFactors().then(({ data, error: listError }) => {
      if (!active) return;
      if (listError) setError('Authenticator load kora jayni.');
      else setFactorId(data.totp[0]?.id ?? '');
    });
    return () => {
      active = false;
    };
  }, [status]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWorking(true);
    setError('');
    const { error: signInError } = await getSupabase().auth.signInWithPassword({ email: email.trim(), password });
    setPassword('');
    setWorking(false);
    if (signInError) setError('Email ba password mileni.');
  }

  async function enroll() {
    setWorking(true);
    setError('');
    const supabase = getSupabase();
    const factors = await supabase.auth.mfa.listFactors();
    for (const factor of factors.data?.all ?? []) {
      if (factor.factor_type === 'totp' && factor.status === 'unverified') {
        await supabase.auth.mfa.unenroll({ factorId: factor.id });
      }
    }
    const result = await supabase.auth.mfa.enroll({ factorType: 'totp', issuer: 'Opurnota Admin' });
    setWorking(false);
    if (result.error) setError('Authenticator setup shuru kora jayni.');
    else setSetup({ id: result.data.id, secret: result.data.totp.secret });
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = setup?.id || factorId;
    if (!id) return;
    setWorking(true);
    setError('');
    const { error: verifyError } = await getSupabase().auth.mfa.challengeAndVerify({ factorId: id, code: code.trim() });
    setWorking(false);
    setCode('');
    if (verifyError) setError('Code mileni. Notun code diye abar try korun.');
    else await refresh();
  }

  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden px-4 py-10">
      <div aria-hidden className="absolute inset-x-0 top-0 h-[22rem] rounded-b-[50%_4rem] bg-gradient-to-br from-brand-ocean via-[#0A4A4F] to-brand-teal" />
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>
      <div className="relative w-full max-w-md">
        <div className="mb-6 flex items-center gap-3 text-white">
          <img src="/opurnota-app-192.png" alt="" className="size-11 rounded-xl shadow-lg" />
          <div>
            <h1 className="text-xl font-bold">Opurnota Admin</h1>
            <p className="text-sm text-white/75">Master control panel</p>
          </div>
          <span className="ml-auto">
            <Badge tone={adminEnvironment === 'production' ? 'danger' : 'warn'}>
              {adminEnvironment === 'production' ? 'PRODUCTION' : 'SANDBOX'}
            </Badge>
          </span>
        </div>

        <div className="grid gap-4 rounded-3xl border border-line bg-surface p-6 shadow-card">
          {!isSupabaseConfigured ? (
            <Notice tone="warn" title="Supabase set kora nei">
              <code>.env.local</code>-e sandbox project-er <code>NEXT_PUBLIC_SUPABASE_URL</code> ar{' '}
              <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> din (<code>.env.example</code> dekhun). Production-er jonno GK-er OK lagbe.
            </Notice>
          ) : status === 'loading' ? (
            <p role="status" className="text-sm text-ink-soft">Account check hocche…</p>
          ) : status === 'signed_out' ? (
            <form onSubmit={signIn} className="grid gap-4">
              <Field label="Email">
                <Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <Field label="Password">
                <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
              <Button type="submit" disabled={working}>{working ? 'Check hocche…' : 'Sign in'}</Button>
            </form>
          ) : status === 'not_admin' ? (
            <>
              <Notice tone="danger">Shudhu admin account dhukte parbe.</Notice>
              <Button variant="secondary" onClick={() => void signOut()}>Onno account</Button>
            </>
          ) : status === 'needs_mfa' ? (
            <>
              {setup && (
                <Notice tone="primary" title="Authenticator app-e ei secret add korun">
                  <code className="break-all font-mono text-xs">{setup.secret}</code>
                </Notice>
              )}
              {factorId || setup ? (
                <form onSubmit={verify} className="grid gap-4">
                  <Field label="Authenticator code (6 digit)">
                    <Input
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="\d{6}"
                      maxLength={6}
                      required
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                      className="text-center font-mono text-lg tracking-[0.5em]"
                    />
                  </Field>
                  <Button type="submit" disabled={working || code.length !== 6}>Verify</Button>
                </form>
              ) : (
                <Button onClick={() => void enroll()} disabled={working}>Authenticator setup shuru korun</Button>
              )}
              <Button variant="ghost" onClick={() => void signOut()}>Onno account</Button>
            </>
          ) : null}
          {error && <p role="alert" className="text-sm font-semibold text-danger-ink">{error}</p>}
        </div>
      </div>
    </main>
  );
}
