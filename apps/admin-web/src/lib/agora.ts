'use client';

import { getSupabase } from './supabase';

/** Same-origin relay (app/api/agora) to the live web endpoint that encrypts the certificate and stores it. */
const endpoint = '/api/agora';

export interface AgoraSettings { app_id: string; activated_at: string }

async function request(body: object): Promise<AgoraSettings | null> {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('signed_out');
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(String(response.status));
  const { settings } = (await response.json()) as { settings?: AgoraSettings | null };
  return settings?.app_id ? settings : null;
}

export const loadAgora = () => request({ action: 'settings' });
export const saveAgora = (appId: string, certificate: string) =>
  request({ action: 'save', appId: appId.trim().toLowerCase(), certificate: certificate.trim().toLowerCase() });
export const disableAgora = () => request({ action: 'disable' });
