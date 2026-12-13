import type { AnyFeatureFlagKey } from './registry';
import type { FlagEvaluationContext, FeatureFlagResolver } from './resolver';
import type { OpurnotaEventBus } from './events';

export type FeatureSlotName =
  | 'home.hero_addon'
  | 'home.listener_card_badge'
  | 'call.pre_connect'
  | 'call.post_summary'
  | 'wallet.addons'
  | 'profile.badges'
  | 'profile.settings_section'
  | 'admin.dashboard_widget';

export interface PluginRuntimeContext {
  readonly flags: FeatureFlagResolver;
  readonly events: OpurnotaEventBus;
}

export interface FeaturePlugin<TSlotRenderer = unknown> {
  readonly id: string;
  readonly flagKey: AnyFeatureFlagKey;
  readonly version: string;
  readonly slots?: Partial<Record<FeatureSlotName, TSlotRenderer>>;
  init?(runtime: PluginRuntimeContext): void | (() => void);
}

/**
 * Micro-feature plugin registry.
 * Allows 1,000+ isolated domain features to mount into UI slots and subscribe to events
 * without editing core screens or core financial RPC wrappers.
 */
export class PluginRegistry<TSlotRenderer = unknown> {
  private readonly plugins = new Map<string, FeaturePlugin<TSlotRenderer>>();
  private readonly teardowns = new Map<string, () => void>();
  private readonly runtime: PluginRuntimeContext;

  constructor(runtime: PluginRuntimeContext) {
    this.runtime = runtime;
  }

  register(plugin: FeaturePlugin<TSlotRenderer>): void {
    if (this.plugins.has(plugin.id)) return;
    this.plugins.set(plugin.id, plugin);
    if (plugin.init) {
      try {
        const teardown = plugin.init(this.runtime);
        if (typeof teardown === 'function') {
          this.teardowns.set(plugin.id, teardown);
        }
      } catch {
        // Plugin init failure must never crash host app
      }
    }
  }

  unregister(pluginId: string): void {
    const teardown = this.teardowns.get(pluginId);
    if (teardown) {
      try {
        teardown();
      } catch {
        // Ignore teardown errors
      }
      this.teardowns.delete(pluginId);
    }
    this.plugins.delete(pluginId);
  }

  getActivePlugins(context: FlagEvaluationContext = {}): FeaturePlugin<TSlotRenderer>[] {
    const active: FeaturePlugin<TSlotRenderer>[] = [];
    for (const plugin of this.plugins.values()) {
      if (this.runtime.flags.isEnabled(plugin.flagKey, context)) {
        active.push(plugin);
      }
    }
    return active;
  }

  getSlotRenderers(
    slot: FeatureSlotName,
    context: FlagEvaluationContext = {},
  ): Array<{ pluginId: string; renderer: TSlotRenderer }> {
    const renderers: Array<{ pluginId: string; renderer: TSlotRenderer }> = [];
    for (const plugin of this.getActivePlugins(context)) {
      const renderer = plugin.slots?.[slot];
      if (renderer !== undefined) {
        renderers.push({ pluginId: plugin.id, renderer });
      }
    }
    return renderers;
  }
}
