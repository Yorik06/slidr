# Slidr

A fast, minimal slideshow player and organizer for **photos and videos** — like the slideshows in macOS Photos or a screensaver, as a small native app for macOS, Windows and Linux (Tauri 2 + React + TypeScript).

![Library](docs/screenshots/library.png)

## Features

- **Library:** large thumbnails; drag in files *or whole folders*; drag to reorder; multi-select (⇧/⌘-click); remove; sort by name or date; duration badges on videos
- **Per item:** photo display time (show default or its own), video mode (whole / first N s / loop for N s) and mute, fit (fit, fill, blurred background), caption
- **Playback:** fullscreen with crossfade, slide, zoom or no transition; Ken Burns pan-and-zoom; shuffle; loop; background music (ducked under video sound); hold to pause; Space, arrows and Esc; auto-hiding controls; the next item is preloaded; videos use the system's hardware decoders
- **Multiple displays:** choose which display to play on
- **`.slidr` project files:** references media (relative paths where possible) plus all settings; detects missing files and relinks them by searching a folder; autosave and crash recovery ([format](docs/FORMAT.md))
- **Export to MP4** (1080p or 4K) with ffmpeg: same transitions, Ken Burns, captions and music as the player
- **GitHub:** sign in with the device flow (token kept in the OS keychain), push/pull a show to a repository with its media in **Git LFS**, open shows from your repos; warns before pushing large media

![Player](docs/screenshots/player.png)

## Keyboard shortcuts

| Action | macOS | Windows / Linux |
|--------|-------|-----------------|
| New / Open / Save / Save As | ⌘N / ⌘O / ⌘S / ⇧⌘S | Ctrl+N / Ctrl+O / Ctrl+S / Ctrl+Shift+S |
| Add photos and videos | ⇧⌘I | Ctrl+Shift+I |
| Play (from the selection) | ⌘↩, or ↩ / Space in the library | Ctrl+Enter, or Enter / Space |
| Select all / remove | ⌘A / ⌫ | Ctrl+A / Delete |
| Undo / Redo | ⌘Z / ⇧⌘Z | Ctrl+Z / Ctrl+Y |
| Export video | ⇧⌘E | Ctrl+Shift+E |
| GitHub | ⇧⌘G | Ctrl+Shift+G |
| While playing: pause / next / previous / stop | Space / → / ← / Esc (hold the mouse to pause) | same |

## Exporting video (ffmpeg)

Export uses [ffmpeg](https://ffmpeg.org). Slidr looks for it in this order:
1. the binary chosen in the export window;
2. the `SLIDR_FFMPEG` environment variable;
3. next to the Slidr executable;
4. `PATH`;
5. Homebrew, `/usr/local/bin`, `/usr/bin`, snap, and common Windows and winget folders.

If it isn't found, the export window says how to install it:
- macOS: `brew install ffmpeg`
- Windows: `winget install ffmpeg`
- Linux: `sudo apt install ffmpeg`

ffmpeg is not bundled with the app (see "Needs a decision" in [CONTRIBUTING](CONTRIBUTING.md)).

## Prerequisites (building)

- Node.js 20+ and npm
- Rust (stable): <https://rustup.rs>
- OS dependencies: <https://tauri.app/start/prerequisites/>
  - macOS: Xcode Command Line Tools
  - Windows: Microsoft C++ Build Tools and WebView2 (preinstalled on Windows 10/11)
  - Linux (Debian/Ubuntu): `sudo apt install libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf libdbus-1-dev`, plus GStreamer plugins for video playback (`gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-libav`)

## Develop

```bash
npm ci
npm run tauri dev
```

## Build installers (one command per OS)

| OS | Command | Output |
|----|---------|--------|
| macOS (universal) | `npm run build:mac` | `src-tauri/target/universal-apple-darwin/release/bundle/{macos/Slidr.app,dmg/*.dmg}` |
| Windows | `npm run build:windows` | `src-tauri\target\release\bundle\{nsis\*.exe,msi\*.msi,*_portable.zip}` |
| Linux | `npm run build:linux` | `src-tauri/target/release/bundle/{appimage/*.AppImage,deb/*.deb}` |

`npm run tauri build` builds for the current machine only. Unsigned builds work for local use; see [docs/SIGNING.md](docs/SIGNING.md) for first-launch notes, macOS signing/notarization, and where the secrets go.

## Releases

Pushing a tag like `v0.2.0` runs `.github/workflows/release.yml`, which builds macOS (universal `.dmg`), Windows (`.exe` installer, `.msi`, portable `.zip`) and Linux (`.AppImage`, `.deb`, `.rpm`) and attaches them to a GitHub Release.

## GitHub sign-in setup

"Sign in with GitHub" needs a GitHub OAuth App client ID with Device Flow enabled. Set it as the `SLIDR_GITHUB_CLIENT_ID` repository variable (or build env var), or paste it into the GitHub window. Steps: [docs/SIGNING.md](docs/SIGNING.md#github-oauth-app-for-sign-in-with-github).

## Tests

```bash
npm run typecheck
npm test                                              # unit + ffmpeg export integration test (skipped without ffmpeg)
npx playwright install chromium && npm run test:e2e   # e2e: library, and the smoke test (3 photos + 1 video → play)
cargo test --manifest-path src-tauri/Cargo.toml       # Rust: media scan, ffmpeg runner, LFS, GitHub, file I/O
```

The e2e tests run the web build, where native features (folders, dialogs, keychain, export, GitHub) use browser fallbacks or are disabled.

## Project layout

```
src/
  model/      .slidr schema (zod), format, path helpers
  library/    grid, inspector, import, sort, reorder, missing-file relink
  player/     fullscreen player, play order, transitions, Ken Burns, displays
  export/     ffmpeg plan (pure) and runner, export window
  github/     sign-in, repo layout + manifest + LFS pointers, push/pull
  io/         open/save/autosave/recovery, settings, dialogs
  state/      zustand store with undo history
  menu/       native menu bar
src-tauri/src/
  media.rs    folder scan, file stats, per-file asset access
  export.rs   ffmpeg detection, probe, run with progress/cancel
  lfs.rs      Git LFS batch upload/download (streamed, hash-checked)
  github.rs   device flow, REST + Git Data API (token stays in Rust)
  keychain.rs OS keychain storage
  fsio.rs     atomic file writes
e2e/          Playwright tests and fixtures
docs/         FORMAT.md, SIGNING.md, example.slidr, screenshots
```

## License

MIT
