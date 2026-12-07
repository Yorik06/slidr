# Build Slidr installers (NSIS .exe, .msi) and a portable .zip on Windows.
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
npm ci
npm run tauri build -- --bundles nsis,msi
$version = (Get-Content package.json | ConvertFrom-Json).version
$zip = "src-tauri/target/release/bundle/Slidr_${version}_x64_portable.zip"
Compress-Archive -Force -Path src-tauri/target/release/slidr.exe -DestinationPath $zip
Write-Host ""
Get-ChildItem src-tauri/target/release/bundle/nsis/*.exe, src-tauri/target/release/bundle/msi/*.msi, $zip | ForEach-Object { $_.FullName }
