// react-native -> react-native-web, plus the few Android-only APIs the shared code imports.
// (Appearance, BackHandler and Vibration are swapped by deep path in metro.config.js, because
// babel-plugin-react-native-web rewrites those imports before they reach this file.)
export * from 'react-native-web';
export { default as Appearance } from './appearance';
export { default as BackHandler } from './back-handler';
export { default as Vibration } from './vibration';
export { default as AppState } from './app-state';

/** Only used behind Platform.OS === 'android' checks; present so the import resolves. */
export const PermissionsAndroid = {
  PERMISSIONS: {} as Record<string, string>,
  RESULTS: { GRANTED: 'granted', DENIED: 'denied', NEVER_ASK_AGAIN: 'never_ask_again' },
  check: async () => true,
  request: async () => 'granted',
  requestMultiple: async () => ({}),
};

export type Permission = string;
