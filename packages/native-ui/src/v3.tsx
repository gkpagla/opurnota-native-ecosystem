import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useSignedIn } from './auth';

/**
 * V3 features (categories, session topic, Break, consent, rewards, referral) on the sandbox `growth`
 * backend (PR 8, docs/v3/backend-foundation.md). Every call is safe on a backend without V3:
 * a missing RPC means "V3 not available" and the feature stays hidden. Server flags decide the rest,
 * so a feature appears only where the server says it is on for this user.
 */

export type V3FlagKey =
  | 'categories.listener_profile_tags'
  | 'categories.guest_discovery_filter'
  | 'achievements.listener_tiers'
  | 'opportunity.centre_enabled'
  | 'opportunity.cash_rewards_enabled'
  | 'opportunity.referral_rewards_enabled'
  | 'policy.consent_gate'
  | 'calls.scheduled_bookings'
  | 'chat.paid_messages'
  | 'support.screen_share';

export interface ServiceCategoryRow { id: string; label_bn: string; label_en: string; description_bn: string; sort_order: number; scheduled_only: boolean }

interface V3Value {
  /** True when the backend has the V3 RPCs. */
  available: boolean;
  flag: (key: V3FlagKey) => boolean;
  /** True when the server sent a value for this flag (a flag the server does not have is unknown, not off). */
  known: (key: V3FlagKey) => boolean;
  categories: ServiceCategoryRow[];
  reload: () => Promise<void>;
}

const V3Context = createContext<V3Value>({ available: false, flag: () => false, known: () => false, categories: [], reload: async () => undefined });

export function useV3() { return useContext(V3Context); }

/** PostgREST answers PGRST202 (or 404) when a function does not exist on this backend. */
export function isMissingRpc(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  return error.code === 'PGRST202' || error.code === '42883' || /could not find the function/i.test(error.message ?? '');
}

const messages: Record<string, string> = {
  listener_only: 'এটি শুধু শ্রোতাদের জন্য।',
  guest_only: 'এটি শুধু অতিথিদের জন্য।',
  account_blocked: 'আপনার একাউন্ট এখন সীমিত।',
  age_18_required: 'চালিয়ে যেতে ১৮+ নিশ্চিত করুন।',
  unknown_code: 'কোডটি সঠিক নয়।',
  referral_window_over: 'রেফারেল কোড দেওয়ার সময় শেষ।',
  already_referred: 'আপনি আগেই একটি রেফারেল কোড দিয়েছেন।',
  break_minutes_1_to_240: 'বিরতি ১ থেকে ২৪০ মিনিটের হতে পারে।',
};

/** Bangla text for a growth RPC error code. */
export function v3ErrorText(error: { message?: string } | null | undefined, fallback = 'কাজটি করা যায়নি। আবার চেষ্টা করুন।') {
  const code = (error?.message ?? '').split(':')[0]?.trim() ?? '';
  if (code === 'feature_off') return 'এই সুবিধা এখন চালু নেই।';
  return messages[code] ?? fallback;
}

async function loadFlags(supabase: SupabaseClient) {
  const { data, error } = await supabase.rpc('v3_feature_flags');
  if (error) return isMissingRpc(error) ? { available: false, flags: {} as Record<string, boolean> } : null; // null = network hiccup
  const rows = Array.isArray(data) ? (data as { key: string; enabled: boolean }[]) : [];
  return { available: true, flags: Object.fromEntries(rows.map((r) => [r.key, Boolean(r.enabled)])) };
}

export function V3Provider({ children }: { children: ReactNode }) {
  const { supabase } = useSignedIn();
  const [available, setAvailable] = useState(false);
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const [categories, setCategories] = useState<ServiceCategoryRow[]>([]);

  const reload = useCallback(async () => {
    const result = await loadFlags(supabase);
    if (!result) return; // keep the last known flags instead of flipping features off
    setAvailable(result.available);
    setFlags(result.flags);
    if (!result.available) return;
    const { data } = await supabase.rpc('v3_service_categories');
    if (Array.isArray(data)) setCategories((data as ServiceCategoryRow[]).filter((c) => !c.scheduled_only).sort((a, b) => a.sort_order - b.sort_order));
  }, [supabase]);

  useEffect(() => {
    void reload();
    // Flags can change on the server (or the first load can fail offline): check again when the app comes back.
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') void reload(); });
    return () => sub.remove();
  }, [reload]);

  const value = useMemo<V3Value>(() => ({ available, flag: (key) => available && flags[key] === true, known: (key) => available && key in flags, categories, reload }), [available, flags, categories, reload]);
  return <V3Context.Provider value={value}>{children}</V3Context.Provider>;
}
