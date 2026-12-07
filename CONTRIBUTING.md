# Contributing to Slidr

1. Fork and clone, then `npm ci`.
2. Install the Tauri prerequisites for your OS: <https://tauri.app/start/prerequisites/>. Install ffmpeg to run the export integration test.
3. Create a feature branch from `main` (`feat/…`, `fix/…`). `main` is protected: every change lands through a pull request with green CI.
4. Before opening a PR run:
   - `npm run typecheck`
   - `npm test` (unit tests, plus the ffmpeg integration test when ffmpeg is installed)
   - `npm run test:e2e` (Playwright; run `npx playwright install chromium` once)
   - `cargo test --manifest-path src-tauri/Cargo.toml`
5. Keep code strictly typed (no `any`). When the `.slidr` format changes, update `docs/FORMAT.md`, bump `version` and handle older files in `src/model/format.ts`.
6. Never log or persist access tokens. Anything secret goes through the OS keychain (`src-tauri/src/keychain.rs`); GitHub HTTP calls stay in Rust.

## Needs a decision

- **Bundling ffmpeg.** Slidr finds an installed ffmpeg and also looks next to its own executable, so a build can ship one there (e.g. as a Tauri sidecar). Bundling adds about 40–80 MB per platform. It also brings license obligations, which depend on the build: LGPL, or GPL if it includes libx264.
