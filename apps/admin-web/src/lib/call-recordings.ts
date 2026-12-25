'use client';

import { getSupabase } from './supabase';

export type RecordingMediaFilter = 'both' | 'audio' | 'video';

export interface RecordingProfile { id: string; nickname: string; role: 'a' | 'b'; avatar: string | null }
export interface RecordingSettings {
  enabled: boolean; selectedUsers: string[]; mediaFilter: RecordingMediaFilter; notice: string; updatedAt: string;
  allGuests: boolean; allListeners: boolean; selectedProfiles: RecordingProfile[];
}
export interface RecordingRow {
  id: string; media: 'audio' | 'video'; status: 'starting' | 'recording' | 'uploaded' | 'failed' | 'deleted';
  startedAt: string; endedAt: string | null; deleteAfter: string | null; error: string | null;
  files: Array<{ key: string; size: number }>; guest: string; listener: string;
}

const base = process.env.NEXT_PUBLIC_CALL_RECORDER_URL?.trim().replace(/\/+$/, '') ?? '';
export const recorderConfigured = base !== '';

export async function loadSettings(): Promise<RecordingSettings> {
  const { data, error } = await getSupabase().rpc('admin_call_recording_settings');
  if (error) throw new Error(error.message);
  return data as RecordingSettings;
}
export type SettingsInput = Pick<RecordingSettings, 'enabled' | 'selectedUsers' | 'mediaFilter' | 'notice' | 'allGuests' | 'allListeners'>;
export async function saveSettings(v: SettingsInput) {
  const { error } = await getSupabase().rpc('admin_set_call_recording_settings', {
    p_enabled: v.enabled, p_selected_users: v.selectedUsers, p_media_filter: v.mediaFilter, p_notice: v.notice,
    p_all_guests: v.allGuests, p_all_listeners: v.allListeners,
  });
  if (error) throw new Error(error.message);
}
export async function findProfiles(search: string, role: '' | 'a' | 'b'): Promise<RecordingProfile[]> {
  const { data, error } = await getSupabase().rpc('admin_call_recording_profiles', { p_search: search, p_role: role });
  if (error) throw new Error(error.message);
  return (data ?? []) as RecordingProfile[];
}
export async function loadRecordings(): Promise<RecordingRow[]> {
  const { data, error } = await getSupabase().rpc('admin_call_recordings_checked', { p_limit: 100 });
  if (error) throw new Error(error.message);
  return (data ?? []) as RecordingRow[];
}

/** Downloads through the recorder worker (it re-checks the admin permission and writes an audit row). */
export async function downloadRecording(row: RecordingRow, file = 0) {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token || !base) throw new Error('not_available');
  const res = await fetch(`${base}/download?id=${row.id}&file=${file}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(String(res.status));
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = 'call-' + row.media + '-' + row.id + '-' + file + '.mp4';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
