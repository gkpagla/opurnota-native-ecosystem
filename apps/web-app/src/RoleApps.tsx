import { GuestBookingScreen, GuestHomeScreen, ListenerHomeScreen, ListenerSlotsScreen, OpurnotaApp, SupportScreen, WalletScreen } from '@opurnota/native-ui';
import guestJson from '../../guest-app/app.json';
import listenerJson from '../../listener-app/app.json';

const logo = require('../assets/icon.png') as number;

// Same screens as apps/guest-app/App.tsx and apps/listener-app/App.tsx, plus the web-only initialRoute.
export function GuestWeb({ register }: { register: boolean }) {
  return (
    <OpurnotaApp
      role="a"
      appVersion={guestJson.expo.version}
      logo={logo}
      initialRoute={register ? 'register' : undefined}
      tabs={{
        home: () => <GuestHomeScreen />,
        booking: () => <GuestBookingScreen />,
        wallet: () => <WalletScreen />,
        support: () => <SupportScreen />,
      }}
    />
  );
}

export function ListenerWeb({ register }: { register: boolean }) {
  return (
    <OpurnotaApp
      role="b"
      appVersion={listenerJson.expo.version}
      logo={logo}
      initialRoute={register ? 'register' : undefined}
      tabs={{
        home: () => <ListenerHomeScreen />,
        booking: () => <ListenerSlotsScreen />,
        wallet: () => <WalletScreen />,
        support: () => <SupportScreen />,
      }}
    />
  );
}
