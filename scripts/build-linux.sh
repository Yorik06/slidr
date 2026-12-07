#!/usr/bin/env bash
# Build Slidr AppImage and .deb. Needs: libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf libdbus-1-dev
set -euo pipefail
cd "$(dirname "$0")/.."
npm ci
npm run tauri build -- --bundles appimage,deb
echo
ls -1 src-tauri/target/release/bundle/appimage/*.AppImage src-tauri/target/release/bundle/deb/*.deb
