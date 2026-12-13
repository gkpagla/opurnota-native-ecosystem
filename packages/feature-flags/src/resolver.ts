import {
  FEATURE_FLAGS,
  type AnyFeatureFlagKey,
  type FeatureFlagDefinition,
  type TargetRole,
} from './registry';

export interface FlagEvaluationContext {
  userId?: string;
  role?: TargetRole;
  appVersion?: string;
}

export interface RemoteFlagOverride {
  enabled: boolean;
  rolloutPercent?: number;
  allowedRoles?: readonly TargetRole[];
  minAppVersion?: string;
  killSwitch?: boolean;
}

export type FlagOverrideMap = Record<string, RemoteFlagOverride>;

export interface FlagStorageAdapter {
  getItem(key: string): Promise<string | null> | string | null;
  setItem(key: string, value: string): Promise<void> | void;
}

function stableBucket(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 100;
}

function compareSemver(current: string, minimum: string): number {
  const a = current.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const b = minimum.split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

const CACHE_KEY = 'opurnota:remote-feature-flags:v1';

/**
 * Offline-first layered feature flag resolver.
 * Priority: KillSwitch -> Local Dev Override -> Remote/Cached Config -> Safe Default.
 */
export class FeatureFlagResolver {
  private readonly definitions = new Map<string, FeatureFlagDefinition>();
  private readonly localOverrides = new Map<string, boolean>();
  private remoteFlags: FlagOverrideMap = {};
  private readonly storage?: FlagStorageAdapter;

  constructor(options?: {
    extraDefinitions?: readonly FeatureFlagDefinition[];
    storage?: FlagStorageAdapter;
  }) {
    for (const def of Object.values(FEATURE_FLAGS)) {
      this.definitions.set(def.key, def);
    }
    if (options?.extraDefinitions) {
      for (const def of options.extraDefinitions) {
        this.definitions.set(def.key, def);
      }
    }
    this.storage = options?.storage;
  }

  registerDefinition(definition: FeatureFlagDefinition): void {
    this.definitions.set(definition.key, definition);
  }

  setLocalOverride(key: AnyFeatureFlagKey, enabled: boolean): void {
    this.localOverrides.set(key, enabled);
  }

  clearLocalOverride(key: AnyFeatureFlagKey): void {
    this.localOverrides.delete(key);
  }

  async hydrateFromCache(): Promise<void> {
    if (!this.storage) return;
    try {
      const raw = await this.storage.getItem(CACHE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        this.remoteFlags = parsed as FlagOverrideMap;
      }
    } catch {
      // Never block boot on corrupt cache
    }
  }

  async applyRemoteFlags(flags: FlagOverrideMap): Promise<void> {
    this.remoteFlags = { ...flags };
    if (!this.storage) return;
    try {
      await this.storage.setItem(CACHE_KEY, JSON.stringify(this.remoteFlags));
    } catch {
      // Ignore quota/storage errors
    }
  }

  isEnabled(key: AnyFeatureFlagKey, context: FlagEvaluationContext = {}): boolean {
    const def = this.definitions.get(key);
    const remote = this.remoteFlags[key];

    // Kill switch always wins for production safety
    if (remote?.killSwitch || def?.killSwitch) return false;

    if (this.localOverrides.has(key)) {
      return this.localOverrides.get(key) === true;
    }

    const allowedRoles = remote?.allowedRoles ?? def?.allowedRoles;
    if (allowedRoles && allowedRoles.length > 0) {
      if (!context.role || !allowedRoles.includes(context.role)) return false;
    }

    const minVersion = remote?.minAppVersion ?? def?.minAppVersion;
    if (minVersion && context.appVersion) {
      if (compareSemver(context.appVersion, minVersion) < 0) return false;
    }

    const baseEnabled = remote ? remote.enabled : (def?.defaultEnabled ?? false);
    if (!baseEnabled) return false;

    const rollout = remote?.rolloutPercent ?? def?.rolloutPercent;
    if (typeof rollout === 'number' && rollout < 100) {
      if (rollout <= 0) return false;
      const seed = `${key}:${context.userId ?? 'anonymous'}`;
      return stableBucket(seed) < rollout;
    }

    return true;
  }

  snapshot(context: FlagEvaluationContext = {}): Record<string, boolean> {
    const result: Record<string, boolean> = {};
    const keys = new Set<string>([
      ...this.definitions.keys(),
      ...Object.keys(this.remoteFlags),
      ...this.localOverrides.keys(),
    ]);
    for (const key of keys) {
      result[key] = this.isEnabled(key, context);
    }
    return result;
  }
}
