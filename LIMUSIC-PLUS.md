# Limusic Plus 0.1.0 — Windows preview

Unofficial GPLv3 derivative; upstream copyright and licenses remain intact.
Development branch: limusic-plus-dev. Original master is kept untouched.

- Stable group moves and exact-position entry in editable manual-order playlists.
- Gentler edge scrolling, display-only uploader label removal.
- Separate desktop identifier: com.ahobakachan.limusicplus.desktop.
- Preview release checks refer to this fork. Automatic installation and switching to the upstream native build are disabled until a dedicated updater signing key exists.
- Direct fork links use limusicplus://; pasted legacy invite links remain supported. Upstream web invite pages may open official Limusic if installed.
- CI: .github/workflows/plus-windows-preview.yml builds on each push to this branch or manual dispatch, tests the UI, checks native DLL imports, and uploads unsigned NSIS EXE/MSI. GitHub Actions must be enabled in the fork. Do not use the inherited upstream release workflow; it requires original signing credentials.
- No changes to YouTube accounts, listening history or private user files were performed.
- First release must be smoke-tested on Windows before promotion. Last.fm requires user-provided API keys as in upstream.

Local verification: Svelte check: 0 errors/warnings; 39/39 self-check scripts passed. Native Windows compilation and runtime not yet verified.

### Spotify append into an existing playlist

A fully read Spotify playlist link can now target an existing owned YouTube Music playlist, from
the import dialog or the destination playlist menu. Append-only scans the complete destination
before searching and again before adding, keeps existing order, and reports added/already
present/unresolved counts. Device-local custom titles, artist credits and album names take
precedence in recording comparison; actual video IDs and durations stay intact. Similar spelling
needs artist/duration evidence, and named remixes, edits and numbered parts are treated
conservatively. No audio fingerprinting or automatic resolution of uncertain matches is performed.
The selected source becomes the playlist's append-only link for later updates.
