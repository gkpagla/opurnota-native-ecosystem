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
  LISTENER_ACHIEVEMENT_TIERS,
  LIVE_PUBLIC_ENDPOINTS,
  SERVICE_CATEGORIES_V3,
  SESSION_TERMINOLOGY_V3,
  buildSessionPricingPresentation,
  createBackendApiClient,
  createClientRuntimeConfig,
  createLiveRpcAdapter,
  validateListenerCategorySelection,
  type AdminNativeRuntimeValues,
  type CashRate,
  type RuntimeEnvironment,
  type SupabaseRpcClientLike,
} from '@opurnota/shared-core';
import {
  ANDROID_NOTIFICATION_CHANNELS,
  INCOMING_CALL_ACTIVITY_FLAGS,
  IncomingCallCoordinator,
  NativeCallController,
  buildCallReliabilityChecklist,
  computeResponsiveLayout,
  parseIncomingPushData,
  type DevicePermissionStatus,
  type NativeMediaBridge,
  type ViewportMetrics,
} from '@opurnota/native-core';
import { buildIncomingCallScreenModel } from './incoming-call-screen-model';

export interface ListenerAppBootstrapOptions {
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
 * Production runtime bootstrap for Listener Android App (Role 'b' — app.opurnota.listener).
 * Combines high-priority data-only FCM push + Realtime + `cash_incoming` deduplication
 * with SIM/WhatsApp-style full-screen lock-screen popup, V3 categories/achievements, and locked live financial RPCs.
 */
export function createListenerAppRuntime(options: ListenerAppBootstrapOptions) {
  const config = createClientRuntimeConfig({
    environment: options.environment,
    appRole: 'b',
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

  const ringTimeoutSeconds =
    options.runtimeValues?.ringTimeoutSeconds ??
    DEFAULT_ADMIN_NATIVE_VALUES.ringTimeoutSeconds;
  const reconnectGraceSeconds =
    options.runtimeValues?.reconnectGraceSeconds ??
    DEFAULT_ADMIN_NATIVE_VALUES.reconnectGraceSeconds;
  const maxFontScaleMultiplier =
    options.runtimeValues?.maxFontScaleMultiplier ??
    DEFAULT_ADMIN_NATIVE_VALUES.maxFontScaleMultiplier;
  const maxCategoriesPerListener =
    options.runtimeValues?.maxCategoriesPerListener ??
    DEFAULT_ADMIN_NATIVE_VALUES.maxCategoriesPerListener;

  const incomingCalls = new IncomingCallCoordinator();
  const calls = new NativeCallController({
    rpc,
    backendApi,
    mediaBridge: options.mediaBridge,
    events,
    createReservationToken: options.createReservationToken,
    reconnectGraceSeconds,
    proximityRoutingEnabled: flags.isEnabled('calls.proximity_earpiece_routing', {
      role: 'b',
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
    incomingCalls,
    brand: BRAND_IDENTITY_V3,
    terminology: SESSION_TERMINOLOGY_V3,
    safetyPolicy: COMMUNITY_SAFETY_POLICY_V3,
    serviceCategories: SERVICE_CATEGORIES_V3,
    achievementTiers: LISTENER_ACHIEVEMENT_TIERS,
    notificationChannels: ANDROID_NOTIFICATION_CHANNELS,
    incomingActivityFlags: INCOMING_CALL_ACTIVITY_FLAGS,
    validateProfileCategories(categoryIds: readonly string[], enabledCategoryIds?: ReadonlySet<string>) {
      return validateListenerCategorySelection(categoryIds, {
        maxAllowed: maxCategoriesPerListener,
        enabledCategoryIds,
      });
    },
    getSessionPricingPreview: (params: { rate: CashRate; categoryLabelBn?: string }) =>
      buildSessionPricingPresentation(params),
    handleFcmDataMessage(data: Record<string, string | undefined>, viewport: ViewportMetrics) {
      const parsed = parseIncomingPushData(data);
      if (!parsed) return null;
      const command = incomingCalls.handlePushPayload(parsed, {
        fullScreenEnabled: flags.isEnabled('calls.fullscreen_incoming_popup', {
          role: 'b',
          appVersion: config.appVersion,
        }),
      });
      return {
        command,
        screenModel: buildIncomingCallScreenModel({
          command,
          viewport,
          useSessionTerminology: flags.isEnabled('terminology.session_mode_v3', {
            role: 'b',
            appVersion: config.appVersion,
          }),
          maxFontScaleMultiplier,
        }),
      };
    },
    pollIncomingOffer: async (viewport: ViewportMetrics) => {
      const { data } = await rpc.checkIncomingCall();
      const offer = Array.isArray(data) ? data[0] : undefined;
      if (!offer) return null;
      const command = incomingCalls.handleRpcOffer(offer, {
        ringTimeoutSeconds,
        fullScreenEnabled: flags.isEnabled('calls.fullscreen_incoming_popup', {
          role: 'b',
          appVersion: config.appVersion,
        }),
      });
      return {
        offer,
        command,
        screenModel: buildIncomingCallScreenModel({
          command,
          viewport,
          useSessionTerminology: flags.isEnabled('terminology.session_mode_v3', {
            role: 'b',
            appVersion: config.appVersion,
          }),
          maxFontScaleMultiplier,
        }),
      };
    },
    getLayout: (metrics: ViewportMetrics) =>
      computeResponsiveLayout(metrics, { maxFontScaleMultiplier }),
    getPermissionChecklist: (status: DevicePermissionStatus) =>
      buildCallReliabilityChecklist('b', status),
  };
}
