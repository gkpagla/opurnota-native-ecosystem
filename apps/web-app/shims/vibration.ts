import { ringStart, ringStop } from './ring';

/** Phone vibration has no meaning in a browser; the repeating ring pattern becomes a ringtone + notification. */
const Vibration = {
  vibrate(pattern?: number | number[], repeat?: boolean) {
    if (Array.isArray(pattern) && repeat) ringStart();
  },
  cancel() { ringStop(); },
};
export default Vibration;
