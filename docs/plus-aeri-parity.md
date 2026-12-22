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
