#!/usr/bin/env bash
# Build the Windows installer without Wine: package with electron-builder (dir target),
# stamp icon/version into the exe, then compile build/installer.nsi with native makensis.
# On Windows you can simply run: npm run dist:win
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./package.json').version")
npx electron-vite build
npx electron-builder --win dir --x64
node scripts/set-exe-icon.mjs "dist/win-unpacked/NEE Launcher.exe" build/icon.ico "$VERSION"
(cd build && makensis -V2 -DVERSION="$VERSION" installer.nsi)
echo "Built dist/NEE-Launcher-Setup-$VERSION.exe"
