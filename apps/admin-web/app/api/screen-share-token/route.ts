import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/** Relay to the live web token route (the Agora key stays only there). The user's Bearer token is forwarded. */
const UPSTREAM = process.env.SCREEN_SHARE_UPSTREAM_URL?.trim() || 'https://opurnota.app/api/screen-share-token';

export async function POST(request: NextRequest) {
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  const body = await request.text();
  const upstream = await fetch(UPSTREAM, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: authorization }, body, cache: 'no-store',
  }).catch(() => null);
  if (!upstream) return NextResponse.json({ error: 'Upstream unavailable' }, { status: 502 });
  const data = await upstream.json().catch(() => ({}));
  return NextResponse.json(data, { status: upstream.status, headers: { 'Cache-Control': 'no-store' } });
}
