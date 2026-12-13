import { ListenerSlotsScreen, ListenerHomeScreen, OpurnotaApp, SupportScreen, WalletScreen } from '@opurnota/native-ui';
import appJson from './app.json';

const logo = require('./assets/icon.png') as number;

/** Listener (role b) — app.opurnota.listener. */
export default function App() {
  return (
    <OpurnotaApp
      role="b"
      appVersion={appJson.expo.version}
      logo={logo}
      tabs={{
        home: () => <ListenerHomeScreen />,
        booking: () => <ListenerSlotsScreen />,
        wallet: () => <WalletScreen />,
        support: () => <SupportScreen />,
      }}
    />
  );
}
