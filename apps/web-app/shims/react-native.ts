// react-native -> react-native-web, plus the few Android-only APIs the shared code imports.
import { ringStart, ringStop } from './ring';

import { Appearance as WebAppearance } from 'react-native-web';

export * from 'react-native-web';

/** react-native-web has no setColorScheme; the app uses it for its light/dark choice (dark is the brand default). */
let forced: 'light' | 'dark' | null = null;
const schemeListeners = new Set<(p: { colorScheme: 'light' | 'dark' | null }) => void>();
export const Appearance = {
  getColorScheme: () => forced ?? WebAppearance.getColorScheme(),
  setColorScheme(value: 'light' | 'dark' | null | undefined) {
    forced = value ?? null;
    schemeListeners.forEach((fn) => fn({ colorScheme: Appearance.getColorScheme() }));
  },
  addChangeListener(fn: (p: { colorScheme: 'light' | 'dark' | null }) => void) {
    schemeListeners.add(fn);
    const base = WebAppearance.addChangeListener((p: { colorScheme: 'light' | 'dark' | null }) => { if (!forced) fn(p); });
    return { remove: () => { schemeListeners.delete(fn); base.remove(); } };
  },
};

/** No hardware back button in a browser. */
export const BackHandler = {
  addEventListener: (_event: string, _handler: () => boolean) => ({ remove: () => undefined }),
  exitApp: () => undefined,
};


/** Phone vibration has no meaning in a browser; the ring pattern becomes a ringtone + notification instead. */
export const Vibration = {
  vibrate(pattern?: number | number[], repeat?: boolean) {
    if (Array.isArray(pattern) && repeat) ringStart();
  },
  cancel() {
    ringStop();
  },
};

/** Only used behind Platform.OS === 'android' checks; present so the import resolves. */
export const PermissionsAndroid = {
  PERMISSIONS: {} as Record<string, string>,
  RESULTS: { GRANTED: 'granted', DENIED: 'denied', NEVER_ASK_AGAIN: 'never_ask_again' },
  check: async () => true,
  request: async () => 'granted',
  requestMultiple: async () => ({}),
};

export type Permission = string;
