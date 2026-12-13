import type { FlagOverrideMap } from '@opurnota/feature-flags';
import {
  DEFAULT_ADMIN_NATIVE_VALUES,
  buildAdminFeatureCatalog,
  sanitizeAdminNativeValues,
  toRemoteFlagOverrides,
  type AdminFeatureControlItem,
  type AdminNativeRuntimeValues,
} from '@opurnota/shared-core';

export interface AdminControlBundle {
  readonly flags: FlagOverrideMap;
  readonly runtimeValues: AdminNativeRuntimeValues;
  readonly updatedAt: string;
}

export interface AdminControlTransport {
  load(): Promise<AdminControlBundle | null>;
  save(bundle: AdminControlBundle): Promise<void>;
}

const LOCAL_STORAGE_KEY = 'opurnota:admin-control-bundle:v1';

/**
 * Safe default sandbox/local transport.
 * Once owner approves the additive production Supabase config table + MFA admin RPC,
 * swap this transport with the Supabase RPC adapter with zero UI changes.
 */
export function createLocalSandboxControlTransport(): AdminControlTransport {
  return {
    async load() {
      if (typeof globalThis.localStorage === 'undefined') return null;
      try {
        const raw = globalThis.localStorage.getItem(LOCAL_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<AdminControlBundle>;
        return {
          flags: parsed.flags && typeof parsed.flags === 'object' ? parsed.flags : {},
          runtimeValues: sanitizeAdminNativeValues(parsed.runtimeValues ?? {}),
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        };
      } catch {
        return null;
      }
    },
    async save(bundle) {
      if (typeof globalThis.localStorage === 'undefined') return;
      globalThis.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(bundle));
    },
  };
}

export function createInitialAdminControlState(bundle?: AdminControlBundle | null): {
  items: AdminFeatureControlItem[];
  runtimeValues: AdminNativeRuntimeValues;
} {
  return {
    items: buildAdminFeatureCatalog(bundle?.flags ?? {}),
    runtimeValues: sanitizeAdminNativeValues(bundle?.runtimeValues ?? DEFAULT_ADMIN_NATIVE_VALUES),
  };
}

export function serializeAdminControlState(
  items: readonly AdminFeatureControlItem[],
  runtimeValues: Partial<AdminNativeRuntimeValues>,
): AdminControlBundle {
  return {
    flags: toRemoteFlagOverrides(items),
    runtimeValues: sanitizeAdminNativeValues(runtimeValues),
    updatedAt: new Date().toISOString(),
  };
}
