// Release channel, version and OTA settings on top of app.json (see docs/release/README.md), plus the
// Firebase config (for closed-app session ringing) only when CI wrote google-services.json from a
// secret. The file is never committed.
const fs = require('fs');
const path = require('path');
const releaseConfig = require('../../scripts/release/expo-release-config.js');

module.exports = ({ config }) => {
  const released = releaseConfig(config);
  const file = path.join(__dirname, 'google-services.json');
  if (!fs.existsSync(file)) return released;
  return { ...released, android: { ...released.android, googleServicesFile: './google-services.json' } };
};
