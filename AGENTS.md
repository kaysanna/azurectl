# AzureCTL releases

- Author commits as `kaysan <kaysan@users.noreply.gitlab.com>`.
- Inspect the working tree and fetch/review contributor changes before editing or publishing. Never force-push.
- Publish only one downloadable asset: `AzureCTL.exe`. The updater reads its size and SHA-256 digest from GitHub's release API; do not add ZIPs, manifests or checksum files.
- Keep only the newest published release. Verify its uploaded executable and latest-release feed before deleting older published releases and their assets. Preserve Git tags and commit history. Use `scripts/publish-release.ps1`.
- Keep local saves, settings, logs, credentials and build output out of source commits.
- Since 0.2.0 the app is Tauri (Rust in `src-tauri`, Svelte in `src`). Keep the version equal in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`; the 0.1.x updater requires the EXE's FileVersion to match the release tag.
- Mutations must reach Azurepro only through its live CTL mailbox or `scripts/ctl.ps1`. Never write the save directly, never retry an indeterminate command, never stop the game or server.
- Before releasing, run `cargo test` in `src-tauri` and `npm run check`.
