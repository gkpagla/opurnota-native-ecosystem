// Release channel, version and OTA settings on top of app.json. See docs/release/README.md.
module.exports = ({ config }) => require('../../scripts/release/expo-release-config.js')(config);
