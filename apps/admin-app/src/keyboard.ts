import { useEffect, useRef, useState } from 'react';
import { Keyboard, type HostInstance } from 'react-native';

/**
 * Edge-to-edge Android does not shrink the window when the keyboard opens, and KeyboardAvoidingView
 * measures from the wrong origin when a status-bar padding sits above it (this hid the message bar).
 * So: measure the real bottom edge of a wrapper in window coordinates and lift by the part the keyboard covers.
 * Attach `ref` to a wrapper whose size does not depend on `lift`; apply `lift` as bottom padding of its child.
 */
export function useKeyboardLift() {
  const ref = useRef<HostInstance>(null);
  const [lift, setLift] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      const top = e.endCoordinates.screenY;
      const view = ref.current;
      if (!view) return;
      view.measureInWindow((_x, y, _w, h) => setLift(Math.max(0, Math.round(y + h - top))));
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setLift(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return { ref, lift };
}
