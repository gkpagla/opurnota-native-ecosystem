// APK rule: a signed-in person stays "online" while logged in with network, even when the app is not in front.
// A browser tab that is hidden reports "background", which would stop the presence ping, call polling and token
// refresh. So on web the app is always "active"; real return-to-front events still arrive (screens refresh then).
import { AppState as WebAppState } from 'react-native-web';

const AppState = {
  get currentState() { return 'active' as const; },
  isAvailable: true,
  addEventListener(type: 'change' | 'focus' | 'blur' | 'memoryWarning', fn: (state: 'active' | 'background' | 'inactive') => void) {
    if (type !== 'change') return WebAppState.addEventListener(type as 'change', fn as never);
    return WebAppState.addEventListener('change', (state: string) => { if (state === 'active') fn('active'); });
  },
};
export default AppState;
