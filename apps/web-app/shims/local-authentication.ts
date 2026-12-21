// No fingerprint/face lock in a browser: the app-lock and quick-login options stay hidden.
export const hasHardwareAsync = async () => false;
export const isEnrolledAsync = async () => false;
export const authenticateAsync = async (_options?: unknown) => ({ success: false as const });
