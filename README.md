# AzureCTL

Admin controls for Azur Promilia's official JP Azurepro server: characters, unlocking,
gear, Anima, Kibo (Aptitude, Potential, Nature, Innate Nature, Star Soul) and World
Difficulty, in one window.

Since 0.2.0 AzureCTL is a Tauri app (Rust + Svelte) with the same liquid-glass look and
Azurepro artwork as Kaysan Launcher. It replaces the 0.1.x WinForms app; 0.1.x installs
update to it automatically.

## Use

1. Build Azurepro using its top-level `build.cmd`.
2. Open `AzureCTL.exe` and choose the Azurepro checkout folder (or its `server` folder).
3. Pick a section on the left, an entry in the library, an action, then Apply
   (Ctrl+Enter). Ctrl+F searches the library; F5 reloads.

**Server running:** edits go straight to the running server through its live CTL mailbox
(`saves/active.bin.ctl`), exactly as `scripts/ctl.ps1` does, without PowerShell. They
apply in about a tenth of a second and the server validates every value.

**Server offline:** lists and Inspect use the compiled server's CTL reader; edits run
`scripts/ctl.ps1`, which also performs Azurepro's build and layout checks.

AzureCTL never writes your save itself, never stops the game or server, and never
retries a command whose outcome is unknown. Accounts are discovered by reading the active
save read-only and verifying its checksum. Azurepro remains the authority for every
prerequisite and cap; Inspect and Catalog show the official limits.

Notes:

- **Set Nature** reads the Kibo's current Natures and sends the whole set with
  `pet set GUID genes`: a filled slot is replaced, an empty slot adds after the last one,
  **Clear Nature slot** removes one and moves later ones up. **Rarity** switches the
  chosen Nature between Normal, Superior and Outstanding.
- **Set Innate Nature** offers only the Innate Natures the selected Kibo's species can
  have, plus **Species default**.
- **Add missing Kibos**, **Add missing · full max**, **Max all Kibos**, **Add Kibo copy**
  and **Remove Kibo** need a current Azurepro server. Removing equipment or a Kibo asks
  first.
- Changing the current map's World Difficulty reloads that scene; leave combat and
  campaigns first.
- Lists preload in the background per folder and player. Edits invalidate them; use
  Refresh to see changes made outside AzureCTL.

The folder choice is stored in `%LOCALAPPDATA%\AzureCTL\settings.json` (shared with 0.1.x).

## Updates

AzureCTL checks GitHub's latest release on launch. A new `AzureCTL.exe` downloads in the
background and is verified against GitHub's SHA-256 digest and size. Click **Restart to
update**, or just close AzureCTL and the update installs. Only `AzureCTL.exe` is replaced;
your Azurepro folder, saves and settings are untouched. Use a folder you own (not
Program Files). Update errors are logged to `%LOCALAPPDATA%\AzureCTL\update-error.txt`.

## Build

Requirements: Node.js 20+, Rust (stable, MSVC) and WebView2 (included with Windows 11).

```
npm install
npm run tauri build -- --no-bundle
```

The executable is `src-tauri\target\release\AzureCTL.exe`. `npm run dev` previews the UI
in a browser with sample data. `cargo test` (in `src-tauri`) checks the save reader,
command validation and update guards.

Display names, Natures and Innate Natures come from official JP revision 3273853 via the
Azur English patch's own catalog; `scripts/export-names.py` and `scripts/export-genes.py`
regenerate `names.json`, `innates.json` and `genes.json`. Thumbnails in `static/images`
come from the official JP client (resource revision 3075915) and work offline.

One release covers servers for the 1.0 and 1.1 clients: every list comes from the connected
server, so entries new in 1.1 only appear on a 1.1 server. `scripts/add-client-1.1.py` adds
their names (translated in `scripts/client-1.1.json`), Innate Natures and thumbnails from the
1.1 client; run it again after `scripts/export-names.py`.

Maintainers publish with `scripts/publish-release.ps1` after bumping the version in
`package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, committing and
pushing.

## License

GNU AGPL-3.0. The liquid-glass refraction layer is adapted from MIT-licensed projects
(see `src/lib/glass.ts`). Game artwork remains the property of its respective owners.
AzureCTL does not bundle a game client, private saves, credentials or server binaries.
