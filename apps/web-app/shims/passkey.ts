// Passkeys are done by the browser on the live website; the app's native passkey flow is hidden on web.
export const Passkey = {
  isSupported: () => false,
  get: async (_request: unknown): Promise<never> => { throw new Error('unsupported'); },
  create: async (_request: unknown): Promise<never> => { throw new Error('unsupported'); },
};
export type PasskeyGetRequest = object;
export type PasskeyCreateRequest = object;
