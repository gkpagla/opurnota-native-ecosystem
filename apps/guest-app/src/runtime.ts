import {
  FeatureFlagResolver,
  OpurnotaEventBus,
  PluginRegistry,
  type FlagStorageAdapter,
} from '@opurnota/feature-flags';
import {
  BRAND_IDENTITY_V3,
  COMMUNITY_SAFETY_POLICY_V3,
  DEFAULT_ADMIN_NATIVE_VALUES,
  LIVE_PUBLIC_ENDPOINTS,
  SERVICE_CATEGORIES_V3,
  SESSION_TERMINOLOGY_V3,
  buildSessionPricingPresentation,
  createBackendApiClient,
  createClientRuntimeConfig,
  createLiveRpcAdapter,
  filterAndRankListeners,
  type AdminNativeRuntimeValues,
  type CashRate,
  type DiscoverableListener,
  type GuestListenerDiscoveryFilter,
  type RuntimeEnvironment,
  type SupabaseRpcClientLike,
} from '@opurnota/shared-core';
import {
  NativeCallController,
  buildCallReliabilityChecklist,
  computeResponsiveLayout,
  type DevicePermissionStatus,
  type NativeMediaBridge,
  type ViewportMetrics,
} from '@opurnota/native-core';

export interface GuestAppBootstrapOptions {
  readonly environment: RuntimeEnvironment;
  readonly supabaseUrl: string;
  readonly supabaseAnonKey: string;
  readonly apiBaseUrl?: string;
  readonly appVersion?: string;
  readonly rpcClient: SupabaseRpcClientLike;
  readonly getAccessToken: () => Promise<string | null>;
  readonly mediaBridge: NativeMediaBridge;
  readonly flagStorage?: FlagStorageAdapter;
  readonly createReservationToken: () => string;
  readonly runtimeValues?: Partial<AdminNativeRuntimeValues>;
}

/**
 * Production runtime bootstrap for Guest Android App (Role 'a' — app.opurnota.guest).
 * Connects directly to existing live Supabase RPCs & Backend Bearer APIs with zero client secrets.
 */
export function createGuestAppRuntime(options: GuestAppBootstrapOptions) {
  const config = createClientRuntimeConfig({
    environment: options.environment,
    appRole: 'a',
    supabaseUrl: options.supabaseUrl,
    supabaseAnonKey: options.supabaseAnonKey,
    apiBaseUrl: options.apiBaseUrl ?? LIVE_PUBLIC_ENDPOINTS.userApiBaseUrl,
    appVersion: options.appVersion ?? '1.0.0',
  });

  const flags = new FeatureFlagResolver({ storage: options.flagStorage });
  const events = new OpurnotaEventBus();
  const plugins = new PluginRegistry({ flags, events });
  const rpc = createLiveRpcAdapter(options.rpcClient);
  const backendApi = createBackendApiClient({
    config,
    getAccessToken: options.getAccessToken,
  });

  const reconnectGraceSeconds =
    options.runtimeValues?.reconnectGraceSeconds ??
    DEFAULT_ADMIN_NATIVE_VALUES.reconnectGraceSeconds;
  const maxFontScaleMultiplier =
    options.runtimeValues?.maxFontScaleMultiplier ??
    DEFAULT_ADMIN_NATIVE_VALUES.maxFontScaleMultiplier;

  const calls = new NativeCallController({
    rpc,
    backendApi,
    mediaBridge: options.mediaBridge,
    events,
    createReservationToken: options.createReservationToken,
    reconnectGraceSeconds,
    proximityRoutingEnabled: flags.isEnabled('calls.proximity_earpiece_routing', {
      role: 'a',
      appVersion: config.appVersion,
    }),
  });

  return {
    config,
    flags,
    events,
    plugins,
    rpc,
    backendApi,
    calls,
    brand: BRAND_IDENTITY_V3,
    terminology: SESSION_TERMINOLOGY_V3,
    safetyPolicy: COMMUNITY_SAFETY_POLICY_V3,
    serviceCategories: SERVICE_CATEGORIES_V3,
    discoverListeners: (
      listeners: readonly DiscoverableListener[],
      filter?: GuestListenerDiscoveryFilter,
    ) => {
      const categoryFilterEnabled = flags.isEnabled('categories.guest_discovery_filter', {
        role: 'a',
        appVersion: config.appVersion,
      });
      return filterAndRankListeners(
        listeners,
        categoryFilterEnabled ? filter : { ...filter, categoryId: 'all' },
      );
    },
    getSessionPricingPreview: (params: {
      rate: CashRate;
      categoryLabelBn?: string;
      guestBalancePaisa?: number | null;
    }) => buildSessionPricingPresentation(params),
    getLayout: (metrics: ViewportMetrics) =>
      computeResponsiveLayout(metrics, { maxFontScaleMultiplier }),
    getPermissionChecklist: (status: DevicePermissionStatus) =>
      buildCallReliabilityChecklist('a', status),
  };
}
