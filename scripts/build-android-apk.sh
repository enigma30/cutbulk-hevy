#!/usr/bin/env bash
set -euo pipefail

# Build CutBulk AI Android native bundle / debug APK via Expo React Native (@cutbulk/mobile)
cd "$(dirname "$0")/.."

echo "==> Exporting CutBulk AI Android bundle (@cutbulk/mobile)..."
pnpm --filter @cutbulk/mobile run bundle:android

if [[ -d "apps/mobile/android" ]] && command -v java >/dev/null 2>&1; then
  echo "==> Android native project detected; building assembleRelease / assembleDebug APK..."
  (cd apps/mobile/android && ./gradlew assembleDebug)
  echo "==> APK ready at apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk"
else
  echo "==> JS/Hermes Android bundle verified in apps/mobile/dist-android!"
  echo "    (Run 'cd apps/mobile && npx expo prebuild --platform android' with Android SDK installed to compile a standalone .apk)"
fi
