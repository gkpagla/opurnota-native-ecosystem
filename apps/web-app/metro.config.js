// Web build of the Guest + Listener apps. The app code is shared with the APKs; only the modules that
// need the phone itself (Agora native engine, ringing service, fingerprint, passkey, SecureStore, OTA) are
// replaced here by browser versions. Nothing in this file affects the Android builds.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const shims = path.join(__dirname, 'shims');

const REPLACE = {
  'react-native': 'react-native.ts',
  '@opurnota/call-native': 'call-native.ts',
  'react-native-agora': 'agora.tsx',
  'react-native-passkey': 'passkey.ts',
  'expo-secure-store': 'secure-store.ts',
  'expo-local-authentication': 'local-authentication.ts',
  'expo-updates': 'updates.ts',
  'expo-application': 'application.ts',
};

// babel-plugin-react-native-web turns `import { X } from 'react-native'` into deep imports of these.
const DEEP = { Appearance: 'appearance.ts', BackHandler: 'back-handler.ts', Vibration: 'vibration.ts', AppState: 'app-state.ts' };

const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const deep = /^react-native-web\/dist\/(?:cjs\/)?exports\/(Appearance|BackHandler|Vibration|AppState)(?:\/index(?:\.js)?)?$/.exec(moduleName);
  const file = deep ? DEEP[deep[1]] : REPLACE[moduleName];
  // The shim files themselves must reach the real react-native-web / SDKs.
  if (file && !context.originModulePath.startsWith(shims + path.sep)) {
    return { type: 'sourceFile', filePath: path.join(shims, file) };
  }
  return (upstream ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
