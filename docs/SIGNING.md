# Code signing, notarization and the GitHub client ID

Signing is **optional**. Without it, every build still works:

- **macOS** builds are ad-hoc signed (`"signingIdentity": "-"` in `tauri.conf.json`), which Apple Silicon requires to launch. Gatekeeper will say the app is from an unidentified developer: right-click **Slidr.app ▸ Open** once, or run `xattr -dr com.apple.quarantine /Applications/Slidr.app`.
- **Windows** builds are unsigned: SmartScreen shows "Windows protected your PC" → **More info ▸ Run anyway**.
- **Linux** packages need no signing.

## macOS: Developer ID signing and notarization

You need a paid Apple Developer account.

1. In Xcode or at developer.apple.com, create a **Developer ID Application** certificate and install it in your login keychain.
2. Export it from Keychain Access as a `.p12` file with a password, then base64 it:
   ```bash
   base64 -i DeveloperID.p12 | pbcopy
   ```
3. Find the identity name:
   ```bash
   security find-identity -v -p codesigning
   ```
   It looks like `Developer ID Application: Your Name (TEAMID1234)`.
4. Create an **app-specific password** at appleid.apple.com (Sign-In and Security ▸ App-Specific Passwords) for notarization.

### In GitHub Actions

Add these under **Settings ▸ Secrets and variables ▸ Actions ▸ Secrets** of the repository. The release workflow (`.github/workflows/release.yml`) only turns signing on when `APPLE_CERTIFICATE` is set.

| Secret | Value |
|--------|-------|
| `APPLE_CERTIFICATE` | the base64 `.p12` from step 2 |
| `APPLE_CERTIFICATE_PASSWORD` | the `.p12` export password |
| `APPLE_SIGNING_IDENTITY` | the identity name from step 3 |
| `APPLE_ID` | your Apple ID email |
| `APPLE_PASSWORD` | the app-specific password from step 4 |
| `APPLE_TEAM_ID` | your 10-character Team ID |

Tauri signs the app with hardened runtime, submits it to Apple's notary service, waits, and staples the ticket to the `.app` and `.dmg`.

### Locally

The certificate only needs to be in your keychain; export the identity and notarization credentials, then build:

```bash
export APPLE_SIGNING_IDENTITY="Developer ID Application: Your Name (TEAMID1234)"
export APPLE_ID="you@example.com" APPLE_PASSWORD="abcd-efgh-ijkl-mnop" APPLE_TEAM_ID="TEAMID1234"
./scripts/build-macos.sh
```

Check the result:

```bash
spctl -a -vvv -t install src-tauri/target/universal-apple-darwin/release/bundle/macos/Slidr.app
```

## Windows signing (optional)

Set `bundle.windows.certificateThumbprint` (and `digestAlgorithm`, `timestampUrl`) in `tauri.conf.json` for a certificate in the Windows store, or use a `signCommand` for cloud signing services. See <https://v2.tauri.app/distribute/sign/windows/>.

## GitHub OAuth app (for "Sign in with GitHub")

Slidr uses the OAuth **Device Flow**, which needs a client ID but no client secret.

1. Go to **GitHub ▸ Settings ▸ Developer settings ▸ OAuth Apps ▸ New OAuth App**.
2. Name: `Slidr`; Homepage URL: your repo URL; Authorization callback URL: your repo URL (unused by device flow but required).
3. Register it, then tick **Enable Device Flow** and save.
4. Copy the **Client ID** (it is public, not a secret).

Then either:

- **Bake it into builds**: add a repository **variable** (Settings ▸ Secrets and variables ▸ Actions ▸ Variables) named `SLIDR_GITHUB_CLIENT_ID`. Locally: `export SLIDR_GITHUB_CLIENT_ID=...` before building.
- **Or enter it in the app**: the GitHub panel asks for a client ID when none is built in, and remembers it.
