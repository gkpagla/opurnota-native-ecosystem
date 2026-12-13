export interface OpurnotaEventMap {
  'auth:signed_in': { userId: string; role: 'a' | 'b' | 'admin' };
  'auth:signed_out': { userId?: string };
  'call:started': { callId: string; media: 'audio' | 'video' };
  'call:connected': { callId: string; media: 'audio' | 'video'; provider: 'agora' | 'webrtc' };
  'call:settled': { callId: string; connectedSeconds: number };
  'wallet:updated': { balancePaisa: number };
  'presence:changed': { isOnline: boolean; isBusy: boolean; acceptsAudio: boolean; acceptsVideo: boolean };
  'network:changed': { isConnected: boolean; type?: string };
  'feature:toggled': { key: string; enabled: boolean };
}

export type OpurnotaEventName = keyof OpurnotaEventMap;
type EventHandler<K extends OpurnotaEventName> = (payload: OpurnotaEventMap[K]) => void;

/**
 * Decoupled typed EventBus.
 * Core modules emit lifecycle events; plugins subscribe without mutating core financial or call flows.
 */
export class OpurnotaEventBus {
  private readonly listeners = new Map<OpurnotaEventName, Set<EventHandler<never>>>();

  on<K extends OpurnotaEventName>(event: K, handler: EventHandler<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler as EventHandler<never>);
    return () => {
      set?.delete(handler as EventHandler<never>);
    };
  }

  emit<K extends OpurnotaEventName>(event: K, payload: OpurnotaEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const handler of set) {
      try {
        (handler as EventHandler<K>)(payload);
      } catch {
        // Isolate plugin failures so core call/wallet execution is never disrupted
      }
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
