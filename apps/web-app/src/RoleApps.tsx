import { GuestBookingScreen, GuestHomeScreen, ListenerHomeScreen, ListenerSlotsScreen, OpurnotaApp, SupportScreen, WalletScreen } from '@opurnota/native-ui';
import type { InitialRoute } from '../../../packages/native-ui/src/nav';
import { VisitorHome } from './VisitorHome';
import guestJson from '../../guest-app/app.json';
import listenerJson from '../../listener-app/app.json';

const logo = require('../assets/icon.png') as number;

// Same screens as apps/guest-app/App.tsx and apps/listener-app/App.tsx, plus the web-only initialRoute.
export function GuestWeb({ start, visitor }: { start?: InitialRoute; visitor?: { onRegister: () => void; onLogin: () => void; takeAutoStart: () => 'audio' | 'video' | undefined } }) {
  return (
    <OpurnotaApp
      role="a"
      appVersion={guestJson.expo.version}
      logo={logo}
      initialRoute={start}
      visitor={visitor ? { home: () => <VisitorHome onRegister={visitor.onRegister} onLogin={visitor.onLogin} takeAutoStart={visitor.takeAutoStart} /> } : undefined}
      tabs={{
        home: () => <GuestHomeScreen />,
        booking: () => <GuestBookingScreen />,
        wallet: () => <WalletScreen />,
        support: () => <SupportScreen />,
      }}
    />
  );
}

export function ListenerWeb({ start }: { start?: InitialRoute }) {
  return (
    <OpurnotaApp
      role="b"
      appVersion={listenerJson.expo.version}
      logo={logo}
      initialRoute={start}
      tabs={{
        home: () => <ListenerHomeScreen />,
        booking: () => <ListenerSlotsScreen />,
        wallet: () => <WalletScreen />,
        support: () => <SupportScreen />,
      }}
    />
  );
}
