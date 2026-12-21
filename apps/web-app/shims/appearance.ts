// react-native-web has no setColorScheme; the app uses it for its light/dark choice (dark is the brand default).
import { Appearance as WebAppearance } from 'react-native-web';

type Scheme = 'light' | 'dark' | null;
let forced: Scheme = null;
const listeners = new Set<(p: { colorScheme: Scheme }) => void>();
const Appearance = {
  getColorScheme: (): Scheme => forced ?? WebAppearance.getColorScheme(),
  setColorScheme(value: Scheme | undefined) {
    forced = value ?? null;
    listeners.forEach((fn) => fn({ colorScheme: Appearance.getColorScheme() }));
  },
  addChangeListener(fn: (p: { colorScheme: Scheme }) => void) {
    listeners.add(fn);
    const base = WebAppearance.addChangeListener((p: { colorScheme: Scheme }) => { if (!forced) fn(p); });
    return { remove: () => { listeners.delete(fn); base.remove(); } };
  },
};
export default Appearance;
