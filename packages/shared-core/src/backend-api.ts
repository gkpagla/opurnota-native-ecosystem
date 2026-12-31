import type { ClientRuntimeConfig } from './config';
import type {
  AgoraTokenResponse,
  PublicPushConfigResponse,
  TurnCredentialsResponse,
} from './types';

export interface BackendApiClientOptions {
  readonly config: Pick<ClientRuntimeConfig, 'apiBaseUrl'>;
  readonly getAccessToken: () => Promise<string | null>;
  readonly fetchImpl?: typeof fetch;
}

const UUID_REGEX = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

/**
 * Authenticated client for existing live backend endpoints (Cloudflare Next.js API routes).
 * All provider secrets (Agora certificate, TURN API token, VAPID private key) stay strictly server-side.
 */
export function createBackendApiClient(options: BackendApiClientOptions) {
  const fetcher = options.fetchImpl ?? globalThis.fetch;
  const baseUrl = options.config.apiBaseUrl.replace(/\/+$/, '');

  async function requireAuthHeaders(): Promise<Record<string, string>> {
    const token = await options.getAccessToken();
    if (!token) {
      throw new Error('Authentication required for backend media request.');
    }
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  }

  return {
    async requestCallMediaToken(callId: string, signal?: AbortSignal): Promise<AgoraTokenResponse> {
      if (!UUID_REGEX.test(callId)) {
        throw new Error('Invalid callId format.');
      }
      const response = await fetcher(`${baseUrl}/api/agora`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify({ action: 'token', callId }),
        cache: 'no-store',
        signal,
      });
      if (!response.ok) {
        throw new Error(`Session media token request failed (${response.status}).`);
      }
      return (await response.json()) as AgoraTokenResponse;
    },

    async requestTurnCredentials(signal?: AbortSignal): Promise<TurnCredentialsResponse> {
      const headers = await requireAuthHeaders();
      const response = await fetcher(`${baseUrl}/api/turn-credentials`, {
        method: 'GET',
        headers: { Authorization: headers.Authorization ?? '' },
        cache: 'no-store',
        signal,
      });
      if (!response.ok) {
        throw new Error(`TURN credentials request failed (${response.status}).`);
      }
      return (await response.json()) as TurnCredentialsResponse;
    },

    async getPublicWebPushKey(signal?: AbortSignal): Promise<PublicPushConfigResponse> {
      const response = await fetcher(`${baseUrl}/api/push`, {
        method: 'GET',
        cache: 'no-store',
        signal,
      });
      if (!response.ok) {
        throw new Error(`Public push config request failed (${response.status}).`);
      }
      return (await response.json()) as PublicPushConfigResponse;
    },
  };
}
