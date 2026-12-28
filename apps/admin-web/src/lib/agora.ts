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

export interface AgoraAccount { app_id: string; label: string; saved_at: string; is_active: boolean }

export async function listAgoraAccounts(): Promise<AgoraAccount[]> {
  const { data, error } = await getSupabase().rpc('admin_agora_accounts');
  if (error) throw new Error(error.message);
  return (data ?? []) as AgoraAccount[];
}
export async function activateAgoraAccount(appId: string): Promise<void> {
  const { error } = await getSupabase().rpc('admin_agora_activate', { p_app_id: appId });
  if (error) throw new Error(error.message);
}
export async function renameAgoraAccount(appId: string, label: string): Promise<void> {
  const { error } = await getSupabase().rpc('admin_agora_set_label', { p_app_id: appId, p_label: label });
  if (error) throw new Error(error.message);
}
