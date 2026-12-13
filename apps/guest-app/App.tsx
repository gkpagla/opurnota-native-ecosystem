import { GuestBookingScreen, GuestHomeScreen, OpurnotaApp, SupportScreen, WalletScreen } from '@opurnota/native-ui';
import appJson from './app.json';

const logo = require('./assets/icon.png') as number;

/** Guest (role a) — app.opurnota.guest. */
export default function App() {
  return (
    <OpurnotaApp
      role="a"
      appVersion={appJson.expo.version}
      logo={logo}
      tabs={{
        home: () => <GuestHomeScreen />,
        booking: () => <GuestBookingScreen />,
        wallet: () => <WalletScreen />,
        support: () => <SupportScreen />,
      }}
    />
  );
}
