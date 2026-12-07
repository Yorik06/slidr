#!/usr/bin/env bash
# Build a universal (Apple Silicon + Intel) Slidr.app and .dmg.
# Unsigned by default (ad-hoc signature). To sign + notarize, export the APPLE_* variables
# described in docs/SIGNING.md before running.
set -euo pipefail
cd "$(dirname "$0")/.."
rustup target add aarch64-apple-darwin x86_64-apple-darwin >/dev/null
npm ci
npm run tauri build -- --target universal-apple-darwin
out=src-tauri/target/universal-apple-darwin/release/bundle
echo
echo "App: $out/macos/Slidr.app"
echo "DMG: $(ls "$out"/dmg/*.dmg)"
