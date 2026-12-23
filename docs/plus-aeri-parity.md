# Limusic Plus — Aeri feature parity and metadata

Source audit: Aeri local README and implementation (GPLv3); Limusic local README, commands and frontend. Existing Limusic architecture is retained; no copying of the Aeri interface.

## Already available or implemented in Limusic
- Gapless playback, crossfade, volume normalization, speed and pitch, lyrics, karaoke, scrobbling, Discord, radio/automix, playlists, comments, mini player, Listen Together.
- Spotify transfer (including update of imported playlist), local music, account switching, remote control/handoff with Limusic Android.
- Plus changes in the preceding branches: multiselect, stable group move/exact position, edge scrolling, title-label cleanup, video search fallback and playlist parsing fixes.
- Hold the left mouse button on a selectable track row for 450 ms to enter multiselect and select the occurrence; short clicks still play. Dragging, scrolling or leaving the row cancels an unfinished hold; the release click cannot deselect the held track.

## Metadata milestone (this patch)
- In track rows and main player surfaces, keep `Artist - Title` in separate fields when the artist repeats or when an untagged/third-party video suggests this form. Preserve tagged releases, meaningful qualifiers and ambiguous multiple-dash titles.
- A guessed name never inherits the uploader's channel ID. It links to artist search; choose an actual artist result in the metadata editor to link its channel.
- Edit title and artist or reset to automatic; use original metadata to undo an incorrect inference.
- Custom JPEG/PNG/WebP artwork selected locally, cropped square to at most 720px, re-encoded to JPEG, stored in IndexedDB and rendered in track rows/main player/theater. The artwork is saved immediately, separately from the text fields.
- Text overrides are keyed by video ID, live only on this device, and affect the view and local playlist filter, not the original recording IDs, queue data, tags, scrobbles, server sorting, YT account metadata or recommendation signals. They do not sync across devices and aren't yet included in Limusic backup. Cover colors, mini player, search cards, OS media metadata and remaining surfaces are future integration.
- Native smoke tests: check actual videos (including BIGWAVE METROPOLIS), tagged upload, multitrack lists, inferred incorrect split, link candidate selection, persistence after relaunch, cover file + removal, storage failure, and fullscreen transitions.

## Prioritized Aeri parity
1. Playlist Repair: unavailable tracks and safe in-place replacement, with snapshots and duplicate-sensitive order (see plus-playlist-repair.md).
2. Upload owned audio from desktop and search private uploaded artists/albums; support their artist pages separately from public artist identity. Aeri's upload flow is a useful reference, but new Limusic implementation must preserve account boundaries and support cancel/progress/errors.
3. Improve Spotify transfer with explicit missing/ambiguous results and repair integration; preserve the existing importer rather than rewrite it.
4. Playlist/sidebar drag and drop (including multiple selected tracks) and batch metadata editor; integrate normalized metadata in local sort and remaining views and backups.
5. Audio controls: compare and add missing EQ, A-B repeat, sleep timer, skip-end silence and music-aware transitions; preserve current gapless/crossfade architecture.
6. Audio recognition, additional authorized user-configured audio sources, supported offline/local-file workflows; assess device casting, theme marketplace/shaders and advanced lyric presentation separately.
7. Port validated UX/metadata and repair behavior to Android. SDK API 37 build blocker must be addressed before packaging or promising APK releases.

No remote YouTube mutations occur in the metadata milestone. A change to the original files/tags or an upload is a separate explicit operation.

## Gesture and persistence follow-up
- Hold the track body (including the artist name) for selection; use its track-number drag handle to reorder a single track. Selected rows can still be dragged as a group. A short artist click keeps navigating normally.
- Single and group moves read the manual playlist order back from YouTube before caching it as saved. Explicit failures or mismatched readback trigger a reload; manual order is remembered on reopening.
- The metadata editor supports multiple independent artist credits, each with its own artist search and channel binding. Old single-artist overrides remain compatible; credits are local display metadata.
- Automated frontend checks cover gesture cancellation, release click suppression, readback and independent artist links. Native Windows WebView and signed-in YouTube playlist persistence still require smoke testing.

## Whole-row playlist gesture and guarded moves
- Playlist mouse gestures are handled on the stable scrolling container, independent of native WebView drag events and row virtualization. Holding mouse still selects; moving it beyond 6 px drags the single row or selected group. Playback and actual action controls keep their normal click behavior. The full row is a drag source, not only the track number.
- Before a move, fetch the account's complete manual order and compare the loaded prefix/snapshot. For YouTube, use individual move writes with readback between them; the local DB retains its atomic group transaction. On failure, verify and attempt to restore the prior order only when unrelated occurrences have not changed. A visible error remains until dismissed; failed recovery is never reported as success.
- A large remote group can take longer because of the verification requests. Native WebView and signed-in YouTube smoke tests remain pending.

## Spotify append-only sync and existing playlist binding (desktop)
- On a playlist you own, open its menu, select Link Spotify playlist, and paste a public Spotify playlist link. The destination is explicit (even with duplicate playlist names). Linking validates both sides without creating a playlist or writing tracks; the update chip starts a manual sync, or enable background checks. New linked/imported sources default to append-only; older source records preserve their legacy mirror behavior until the user changes the per-playlist switch.
- Append-only compares all source tracks against a fresh destination read, including prior imports. Exact video IDs and conservative title/artist/version/duration matches avoid duplicate uploads when identifiable. Ambiguous/missing matches are skipped and counted. A pre-match destination scan skips needless network lookups; the destination is read again before adding.
- The append-only path calls only add operations (no playlist sorting or removal). Existing entries retain their relative order; YouTube's own insertion preference determines where newly added rows appear. Existing local lists use their normal append transaction. Background checks still run at a six-hour interval while the desktop is open, including unchanged sources in append-only mode, so manually removed source tracks may return on the next sync. Source account checks and ownership checks guard destination writes. No bulk matching of multiple playlists by name yet; a future batch link review can offer explicit title-based suggestions.
- Frontend check/build passed; backend unit tests and Windows package are CI-gated. Signed-in end-to-end testing is pending.
- Android SDK 37.0 install and universal APK packaging succeeded in Android preview run 51041622445; port parity features after desktop smoke testing. The desktop append-only change is not yet ported.

## Batch metadata and local metadata sorting
- Multiselect's floating action bar opens a batch editor for literal title find/replace,
  independent artist credits (with optional official channel binding), album and year.
  Only checked fields change; a preview counts distinct recordings, and commits all
  text overrides in one local storage write. Existing lyrics, cover artwork, untouched
  tags, original IDs and playlist occurrences are retained. The Spotify duplicate matcher
  receives the updated overrides through the existing synchronization path.
- Playlists with server sorting offer separate local title/artist/album orders. These use
  displayed metadata across loaded pages and preserve raw rows, without storing a
  YouTube sort preference. Existing account sort options and manual ordering remain.
  Lists without server sorting use displayed tags in their regular local sorts.
- Regression tests cover deduplication by recording identity, metadata preservation,
  rejecting blank titles, and local sort without server writes. Cross-device metadata
  sync, metadata backup and native runtime smoke testing remain outstanding.

## User-prioritized remainder (2026-12-23)
- Skip new equalizer and advanced/music-aware crossfade features. Leave existing audio behavior intact.
- Prioritize sidebar playlist drop, unresolved Spotify import review, metadata/artwork backup,
  authorized external audio import, and Android feature parity including private metadata sync.
- A-B repeat, sleep timer, skip-end silence, audio recognition and theme/shader enhancements
  remain optional lower-priority work, not blockers for library-management releases.

## Sidebar copying and unresolved Spotify import review (desktop)
- Drag one row or a selected group to a writable playlist in the sidebar. This
  copies tracks, skips existing video IDs, and leaves the source untouched.
  Dragging within the current playlist retains manual reorder behavior.
- Linked append-only Spotify playlists expose a review of missing and ambiguous
  tracks after the next completed sync. Browse candidates, search music/videos,
  paste a YouTube link, preview a candidate, or select a privately uploaded track.
  Adding a replacement requires an explicit confirmation.
- The latest completed sync's report and confirmed replacements are local to the
  source/destination pair and account. A confirmed recording already present in
  the destination is skipped by future syncs even with different metadata.
  Reports from before installing this change are not reconstructed automatically.
- Desktop only; native runtime, signed-in operations and Android parity are pending.

## Append-only matcher follow-up
- Verify every returned song before choosing the best candidate; if no song qualifies,
  try videos and (when different) the shorter normalized query. Keep up to six
  candidates for review after ranking, rather than reducing the pool beforehand.
- Reuse proven older matches only; unresolved results use a separate versioned cache
  with a 24-hour retry interval. Existing per-playlist manual decisions remain intact.
- Exact title and artist with an identical nonempty album can tolerate up to eight
  seconds of duration difference for unqualified tracks; otherwise retain the
  four-second limit. Recognize the standard YouTube " - Topic" suffix. Different
  versions and artists still require manual review.

## Single-row drag regression
- Outside selection mode, capture the row's own occurrence ID directly and use
  the same safe move plan as a selected group. No checkbox keys or selection
  state are required for an individual drag.
- In-list drop takes precedence over sidebar copying. Revalidate the starting
  order before a write; a refreshed list must not redirect a move.
- Dragging remains available from the track-number handle and non-control body.
  On non-manual sorts, the handle explains that it only copies to another
  playlist; no hidden automatic switch of the playlist's sort preference.

## Native single-row drag restoration
- Restore the original browser dragstart/dragover/drop path on normal-mode rows,
  while selected groups retain their mouse gesture. Both use the same validated
  occurrence-based move plan. Native drag also supports copying into sidebar
  playlists, and has bounded edge scroll and cleanup when cancelled.
- Simulated native events check single-row drag initiation, drop and cancellation;
  the Windows WebView interaction still needs a signed-in smoke test.

## Portable metadata backup (desktop)
- Settings > Data > Track metadata and artwork backup: export a separate versioned JSON file containing device-local title, independent artist credits, album/year, lyrics and actual custom JPEG artwork. No credentials, original audio, remote playlist writes or listening history are included. Local recording identifiers can contain original file paths; the file is unencrypted and intended for private use.
- Restore previews file counts and validates IDs, duplicate rows, known metadata fields, version, JPEG bytes and frame dimensions before any changes. Keep existing edits/covers by default, or explicitly replace overlapping records. Never remove edits missing from the file. Artwork is written in one IndexedDB transaction, with compensating localStorage rollback on abort; importer matching metadata refreshes after success. No app relaunch needed.
- Version 1 limits: 128 MiB per file, 100,000 records per section, 2 MiB per JPEG with square dimensions at most 720px. Local file IDs are exact and are not remapped between machines. Separate manual backup only; automatic backups and Android restore are not yet integrated.
- The next milestone is the Android overlay using the same recording and field schema, followed by opt-in account-scoped peer sync with per-field versions/tombstones and bounded artwork transfers. Keep credentials and track audio out of the protocol. Custom track ratings are excluded by user request.

## Device metadata mirror v1 (Windows → Android)

- Uses existing paired Device Link WebSocket `remote` relay. No new hosting or changes to the server required. Desktop Settings → Devices → Share custom track metadata on the chosen phone; then Android Settings → Devices → device menu → Receive custom metadata. Both devices must be online (different networks are fine). Desktop app main webview must be loaded.
- Separate per-peer desktop consent and explicit Android source; TLS only. The relay can read payloads (not E2EE). Unlink removes desktop consent and stops receiving; the Android offline copy remains until cleared. Desktop metadata is device-global, not per YouTube account; only ordinary 11-character video IDs cross, never local file paths, audio, credentials or other account data.
- Phone pulls automatically on connection and every minute, or manually. Stable SHA-256 snapshot ID avoids resending unchanged data. Individual requests retrieve at most 48 KiB raw bytes (64 KiB base64), below the relay's 256 KiB cap. Snapshots max 16 MiB, validated against schema, JPEG dimensions and digest before atomic replacement in a separate Android datastore. Retry/timeout preserves last complete copy. Reset/removal on desktop propagates with next complete snapshot.
- Android playlist rows and mini-player display custom text and artwork, full player text respects artist override and verified channel links, remote playlist filter searches edits including album. Other display surfaces, lyrics rendering, two-way editing/conflict resolution and end-to-end cryptography remain future work. No changes to raw player IDs, YouTube writes or recommendations.
- Desktop frontend self-checks exercise request validation and UTF-8 chunking; Android host tests pin schema validation. Live two-device and native builds still need verification.
