import { OpurnotaApp } from '@opurnota/native-ui';
import appJson from './app.json';

const logo = require('./assets/icon.png') as number;

/** Guest (role a) — app.opurnota.guest. */
export default function App() {
  return <OpurnotaApp role="a" appVersion={appJson.expo.version} logo={logo} />;
}
