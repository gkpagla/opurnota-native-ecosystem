#!/usr/bin/env bash
# Adds release signing to an Expo-generated android/ project.
# Run inside apps/<app>/android after `expo prebuild`. Reads the keystore from env
# (GitHub Secrets): ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD.
# With REQUIRE_SIGNING=1 a missing secret is an error; otherwise the debug key is used (test builds only).
set -euo pipefail

missing=""
for v in ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD; do
  [ -n "${!v:-}" ] || missing="$missing $v"
done
if [ -n "$missing" ]; then
  if [ "${REQUIRE_SIGNING:-0}" = "1" ]; then
    echo "::error::Release signing secrets missing:$missing. See docs/release/README.md."
    exit 1
  fi
  echo "No signing secrets: the APK is signed with the debug key (testing only, not for users)."
  exit 0
fi

echo "$ANDROID_KEYSTORE_BASE64" | base64 -d > app/release.keystore
{
  echo ""
  echo "OPURNOTA_STORE_FILE=release.keystore"
  echo "OPURNOTA_STORE_PASSWORD=$ANDROID_KEYSTORE_PASSWORD"
  echo "OPURNOTA_KEY_ALIAS=$ANDROID_KEY_ALIAS"
  echo "OPURNOTA_KEY_PASSWORD=$ANDROID_KEY_PASSWORD"
} >> gradle.properties
cat >> app/build.gradle <<'GRADLE'

android {
    signingConfigs {
        opurnotaRelease {
            storeFile file(OPURNOTA_STORE_FILE)
            storePassword OPURNOTA_STORE_PASSWORD
            keyAlias OPURNOTA_KEY_ALIAS
            keyPassword OPURNOTA_KEY_PASSWORD
        }
    }
    buildTypes { release { signingConfig signingConfigs.opurnotaRelease } }
}
GRADLE
echo "Release signing configured."
