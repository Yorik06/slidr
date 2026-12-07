# Slidr

A cross-platform desktop app for creating and presenting slide decks and photo/video slideshows. Built with **Tauri 2 + React + TypeScript**, so it ships as small native bundles for macOS, Windows and Linux.

## Features

- **Editor**: slide sidebar (add with a layout, duplicate, delete, drag to reorder); canvas with text boxes, images, videos and shapes; move and resize; font, size, color, bold/italic/underline, alignment, line height; layer order; speaker notes; undo/redo
- **5 themes** (Paper, Midnight, Ocean, Sunset, Forest) and **5 layouts** (Title, Title + Content, Two Columns, Image + Caption, Blank)
- **Image & video slideshows**: pick or drop a batch of photos/videos to get full-screen slides that advance on a timer (photos) or when the video ends, with an optional loop
- **Present**: fullscreen with keyboard/click navigation; **Presenter view** with notes, timer, clock and next-slide preview; audience window goes fullscreen on a second display
- **Transitions**: fade, slide, none
- **Files**: documented [`.slidr` format](docs/FORMAT.md), autosave, crash recovery, recent files, drag-and-drop
- **Export**: PDF, PNG per slide, PowerPoint (.pptx, partial: no transitions/timings)
- **GitHub**: device-flow sign-in (token in the OS keychain), connect a deck to a repo, pull, commit & push, conflict choice, open decks from your repos
- Native menus and shortcuts, light/dark mode following the OS, window size/position restore

## Keyboard shortcuts

| Action | macOS | Windows / Linux |
|--------|-------|-----------------|
| New / Open / Save / Save As | ⌘N / ⌘O / ⌘S / ⇧⌘S | Ctrl+N / Ctrl+O / Ctrl+S / Ctrl+Shift+S |
| Undo / Redo | ⌘Z / ⇧⌘Z | Ctrl+Z / Ctrl+Y |
| New slide | ⇧⌘M | Ctrl+Shift+M |
| Present / Presenter view | ⌘↩ / ⇧⌘↩ | Ctrl+Enter / Ctrl+Shift+Enter |
| Export PDF | ⇧⌘E | Ctrl+Shift+E |
| GitHub panel | ⇧⌘G | Ctrl+Shift+G |
| Next / previous slide (presenting) | → Space PgDn / ← PgUp | same |
| Black screen / end show | B / Esc | same |
| Edit text / delete / nudge / duplicate | ↩ / ⌫ / arrows (⇧ ×10) / ⌘D | Enter / Del / arrows / Ctrl+D |

## Prerequisites

- Node.js 20+ and npm
- Rust (stable): <https://rustup.rs>
- OS dependencies: <https://tauri.app/start/prerequisites/>
  - macOS: Xcode Command Line Tools
  - Windows: Microsoft C++ Build Tools and WebView2 (preinstalled on Windows 10/11)
  - Linux (Debian/Ubuntu): `sudo apt install libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf libdbus-1-dev`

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

`npm run tauri build` builds for the current machine only.

Unsigned builds work for local use; see [docs/SIGNING.md](docs/SIGNING.md) for first-launch notes, macOS signing/notarization, and where the secrets go.

## Releases

Pushing a tag like `v0.1.0` runs `.github/workflows/release.yml`, which builds macOS (universal `.dmg`), Windows (`.exe` installer, `.msi`, portable `.zip`) and Linux (`.AppImage`, `.deb`, `.rpm`) on GitHub-hosted runners and attaches them to a GitHub Release.

## GitHub sign-in setup

"Sign in with GitHub" needs a GitHub OAuth App client ID with Device Flow enabled. Set it as the `SLIDR_GITHUB_CLIENT_ID` repository variable (or build env var), or paste it into the GitHub panel. Steps: [docs/SIGNING.md](docs/SIGNING.md#github-oauth-app-for-sign-in-with-github).

## Tests

```bash
npm run typecheck
npm test                                   # unit tests: file format, sync logic, model, presenting
npx playwright install chromium && npm run test:e2e   # e2e smoke test in the browser build
cargo test --manifest-path src-tauri/Cargo.toml       # Rust: file I/O, GitHub API logic
```

The e2e tests run the web build (`npm run dev`), where native features (dialogs, keychain, GitHub) are replaced by browser fallbacks.

## Project layout

```
src/
  model/      deck schema (zod), .slidr format, themes, layouts, pure deck operations
  state/      zustand store with undo history, status bar state
  render/     SlideView: renders a slide at 1920×1080 (editor, thumbnails, presenting, export)
  editor/     sidebar, canvas, toolbar, inspector, media slideshow builder
  present/    fullscreen, presenter view, audience window, transitions, auto-advance
  io/         open/save/autosave/recovery, settings, dialogs, drag-and-drop, media import
  export/     PDF, PNG, PPTX
  github/     sign-in panel, sync decisions (pure) and actions
  menu/       native menu bar
src-tauri/src/
  fsio.rs     atomic file reads/writes
  github.rs   device flow + REST calls (token stays in Rust)
  keychain.rs OS keychain storage
  open_file.rs files opened from Finder/Explorer
e2e/          Playwright tests
docs/         FORMAT.md, SIGNING.md, example.slidr
```

## License

MIT
