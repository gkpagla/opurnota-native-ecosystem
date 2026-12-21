import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Server-side relay to the live web's /api/agora. That endpoint (which holds the encryption key) only accepts
 * browser calls from its allow-listed admin origin, so the relay sends that origin from the server.
 * The admin's own Supabase session token is forwarded; the database still requires an MFA admin.
 */
const UPSTREAM = process.env.AGORA_UPSTREAM_URL?.trim() || 'https://opurnota.app/api/agora';
const UPSTREAM_ORIGIN = 'https://opurnota-admin-staging.opurnota-bd.workers.dev';
const ACTIONS = new Set(['settings', 'save', 'disable']);

export async function POST(request: NextRequest) {
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { action?: string } | null;
  if (!body || typeof body.action !== 'string' || !ACTIONS.has(body.action)) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
  const upstream = await fetch(UPSTREAM, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: authorization, Origin: UPSTREAM_ORIGIN },
    body: JSON.stringify(body),
    cache: 'no-store',
  }).catch(() => null);
  if (!upstream) return NextResponse.json({ error: 'Upstream unavailable' }, { status: 502 });
  const data = await upstream.json().catch(() => ({}));
  return NextResponse.json(data, { status: upstream.status, headers: { 'Cache-Control': 'no-store' } });
}
