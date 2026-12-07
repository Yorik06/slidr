# Contributing to Slidr

1. Fork and clone, then `npm ci`.
2. Install the Tauri prerequisites for your OS: <https://tauri.app/start/prerequisites/>.
3. Create a feature branch from `main` (`feat/…`, `fix/…`). `main` is protected: every change lands through a pull request with green CI.
4. Before opening a PR run:
   - `npm run typecheck`
   - `npm test` (unit tests)
   - `npm run test:e2e` (Playwright smoke test; run `npx playwright install chromium` once)
   - `cargo test --manifest-path src-tauri/Cargo.toml`
5. Keep code strictly typed (no `any`), and update `docs/FORMAT.md` when the `.slidr` format changes (bump `version` and add a migration in `src/model/format.ts`).
6. Never log or persist access tokens. Anything secret goes through the OS keychain (`src-tauri/src/keychain.rs`).
