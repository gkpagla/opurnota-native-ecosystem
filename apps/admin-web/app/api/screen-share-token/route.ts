import { createDecipheriv } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { RtcRole, RtcTokenBuilder } from 'agora-token';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Agora token for ONE accepted support screen share (admin uid 1, user uid 2, channel ss-<id>).
 * The database (screen_share_context) decides who may join and only while the share is accepted;
 * the certificate is decrypted here with the same key the live /api/agora uses (secret AGORA_CONFIG_KEY_V2).
 * Token lives 30 minutes; the apps renew it by asking again. Nothing is recorded.
 */
const headers = {
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers });
}

export async function POST(request: NextRequest) {
  const respond = (data: object, status = 200) => NextResponse.json(data, { status, headers });
  try {
    const authorization = request.headers.get('authorization');
    if (!authorization?.startsWith('Bearer ')) return respond({ error: 'Authentication required' }, 401);
    const body = (await request.json().catch(() => null)) as { shareId?: string } | null;
    if (!body || typeof body.shareId !== 'string' || !uuid.test(body.shareId)) return respond({ error: 'Invalid request' }, 400);
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const secret = process.env.AGORA_CONFIG_KEY_V2 ?? process.env.AGORA_CONFIG_KEY;
    if (!url || !anon || !secret || !/^[a-f0-9]{64}$/.test(secret)) return respond({ error: 'unavailable' }, 503);
    const db = createClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authorization } },
    });
    const { data, error } = await db.rpc('screen_share_context', { p_id: body.shareId }).maybeSingle()
      .overrideTypes<{ app_id: string | null; encrypted_certificate: string | null; uid: number; channel: string }>();
    if (error || !data?.app_id || !data.encrypted_certificate) return respond({ error: 'unavailable' }, 403);
    const encrypted = Buffer.from(data.encrypted_certificate, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', Buffer.from(secret, 'hex'), encrypted.subarray(0, 12));
    decipher.setAAD(Buffer.from(data.app_id));
    decipher.setAuthTag(encrypted.subarray(12, 28));
    const certificate = Buffer.concat([decipher.update(encrypted.subarray(28)), decipher.final()]).toString();
    const token = RtcTokenBuilder.buildTokenWithUid(data.app_id, certificate, data.channel, data.uid, RtcRole.PUBLISHER, 1800, 1800);
    return respond({ appId: data.app_id, uid: data.uid, channel: data.channel, token });
  } catch {
    return respond({ error: 'failed' }, 500);
  }
}
