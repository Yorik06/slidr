# Slidr

A cross-platform desktop app for creating and presenting slide decks. Built with Tauri 2, React and TypeScript.

## Prerequisites

- Node.js 20+ and npm
- Rust (stable) – <https://rustup.rs>
- Platform dependencies – <https://tauri.app/start/prerequisites/>

## Develop

```bash
npm ci
npm run tauri dev
```

## Build

| OS | Command | Output |
|----|---------|--------|
| macOS | `npm run tauri build` | `src-tauri/target/release/bundle/{macos,dmg}` |
| Windows | `npm run tauri build` | `src-tauri\target\release\bundle\{nsis,msi}` |
| Linux | `npm run tauri build` | `src-tauri/target/release/bundle/{appimage,deb}` |

## License

MIT
