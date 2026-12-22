# Limusic Plus: playlist fidelity and repair

## In this patch
- Videos from both mixed and filtered music search are merged by video ID. The filtered results retain their richer metadata; the hide-video preference still applies.
- The playlist parser reads the track shelf (not suggestions) and traverses both track and episode renderers in their original order.
- Cache revalidation compares per-occurrence IDs and will not retain a longer cached list if the new response has no continuation.

## Follow-up: unavailable tracks and repair (desktop, then Android)
- Retain unavailable, private, deleted, or region-blocked entries returned by YouTube at their original ordinal positions. Preserve original video ID if any, playlistSetVideoId and last-known title/artist/duration. Use a distinct non-playable placeholder model rather than inventing playable video IDs.
- If upstream completely omits an entry, recover its identity only from a prior snapshot or user-provided export. Distinguish temporary playback failures from explicit unavailability.
- Scan playlist, rank alternative YT Music audio/video results by artist/title/duration/version; offer preview and confidence, confirm ambiguous matches (including full albums, remixes and live versions).
- Replace in place, keep duplicates distinct by occurrence ID, verify the new row before deleting the old, journal changes for rollback. Never mutate a read-only playlist or delete originals automatically.
- Support user-owned or authorized local audio import and matching; optionally upload through a supported account flow.
- Test missing IDs, duplicate songs, changed region, pagination, order across clients, ambiguous candidates and rollback after partial failures.
- Remaining cache limitation: an external edit below the first page that keeps the count and first page unchanged can leave cached pages stale. Add explicit refresh and snapshot invalidation without breaking scroll restoration.
- Live reproduction to verify: BIGWAVE METROPOLIS (full album as a video); compare exact playlist order using the same account and sort.

## Android CI blocker
Run 51015609978 failed at checkDebugAarMetadata: around 30 dependencies require API 37 or newer. The API 36 fallback is incompatible. Earlier installation of platforms;android-37 failed even with channel 3. The Android workflow now installs the correctly named `platforms;android-37.0` package and retains compileSdk 37. The SDK step passed in run 51026040022; APK compilation was still in progress when this was written. Do not bypass AAR validation or blindly downgrade dependencies.

## External audio acquisition and library import (planned, not implemented)

Use one import pipeline both for replacing an unavailable playlist entry and adding music that YT Music never had. The input may be a user-owned audio file/folder (bulk and drag/drop), a downloaded purchase/free release, or an authorized direct download URL supplied by the user. Source adapters must use permitted downloads, not automate obtaining unlicensed recordings. Keep local-only import available even when upload isn't possible.

1. Stage files in a temporary location; for URL inputs require HTTPS, validate redirect destinations, reject local/private-network targets and non-audio content, enforce size/time limits, and never send YouTube cookies to an external source. Preserve the source file; clean partial downloads on cancel.
2. Read tags, album art and audio duration; propose title/artist edits (without changing the original file) and match by title, artist, duration and version. Preview and confirm ambiguous or conflicting matches.
3. Choose destination: local library, YT Music private Uploads, or an existing editable playlist. For replacement, retain the original occurrence and position in a repair journal. For regular import, optionally add multiple uploaded songs to a chosen playlist in the supplied order.
4. For YT Music uploads, use the signed-in personal account with explicit confirmation; wait for a real playable upload ID and confirm it is available to that same account. Do not equate the upload acknowledgement with a playable track. Handle duplicates, asynchronous processing, account switch, cancellation, quota and failures.
5. For playlist replacement, insert the verified candidate at the original ordinal position (check occurrence IDs and ordering); verify before removing the old entry, journal partial results. A failed transfer must never delete the original entry.
6. For imports from Spotify, expose unresolved items as the same repair queue so a user can resolve gaps with a catalog match or an authorized audio file rather than restarting the entire import.

Private uploads can be mixed with catalog songs in playlists but are only playable by the uploading account; they don't feed YouTube Music's recommendation system. See https://support.google.com/youtubemusic/answer/9716522 for official restrictions. The official web upload is a usable manual fallback, not proof that an unofficial native upload flow has been implemented.

## Explicit unavailable rows and replacement search — first implementation

- Carry the renderer’s GREY_OUT / explicit unplayable flag through SongItem (default false for old rows). When a row still has its video ID, keep its original title and playlist position; show it as unavailable instead of treating it as a working play target. Revalidation also compares the flag, so a first-page status change invalidates a stale list.
- Clicking a marked row or choosing Find replacement from the track menu opens the normal YT Music search prefilled with artist and title. The menu is also available on ordinary non-local tracks whose availability the source does not mark. Nothing is deleted or replaced by this search.
- Pending: no-ID placeholders, full-list availability refresh, explicit playability check for unmarked rows, verified in-place replacement, rollback and external upload. Live reproduction with the affected user's YouTube account is still needed.

## Candidate chooser and guarded replacement (desktop)
- Owned/editable remote playlist rows with occurrence IDs now open an in-place replacement dialog, with editable search, catalog/video results, basic title/artist ranking, and explicit candidate confirmation. No automatic choice is made.
- Read a complete manual account order; validate candidate metadata, add one new occurrence (including deliberate duplicates), verify the original rows are unchanged, move the new occurrence immediately before the old one, then verify before deleting the original by occurrence ID. Verify final order. If insertion or confirmation fails, keep the old occurrence and report that the new copy might remain. If removal was requested but confirmation fails, report uncertainty.
- The dialog does not yet verify actual stream playback, support no-ID rows, upload local audio or bulk automatic replacements. Live signed-in smoke testing remains pending.

## Account order fidelity follow-up
- Remote playlist opening always fetches the account's current order (unless a deliberate local view sort is saved). Old plain-manual local overrides are ignored and previously loaded continuation pages are never spliced onto a new first page. Sort menu offers an explicit account-order reload (read-only).
- Follow server-supplied continuation tokens one page at a time for the playlist display and write verification. Reject overlapping occurrence IDs while retaining repeated videos with distinct IDs. This may load very large playlists slower than speculative parallel pagination.
- Live comparison against Aeri and YT Music on the affected account is still required.

## Whole-playlist repair (desktop preview)
- Read all available pages into a repair dialog, show flagged occurrences and report the gap against the server's declared count. Optional deeper player-status probes detect unmarked refusals, without starting playback. A refusal may reflect the client/account rather than permanent unavailability.
- Search both song and video catalogs using the import request budget. Only suggest a selection for a matching normalized artist, title and duration within four seconds; otherwise leave the choice to the user. Confirm selected replacements as a batch.
- Validate a candidate's player status, apply each replacement with the existing ordered/verified single-occurrence operation, stop on the first failure, and refresh the source list after writes. No fully atomic multi-row rollback; partial writes can leave an additional occurrence. No automatic external file acquisition/upload or recovery of omitted identities yet.
- Windows preview now publishes verified installers before the independent Spotify Rust test, which previously failed to link a V8 archive after the installer was already built. The test remains enabled and retries with a clean V8 package build.

## Comparison and uploaded recordings (desktop)
- The replacement dialog now previews the original and selected alternative with an isolated mpv transport, real clock/duration, pause, stop and seek. Opening the dialog does not start audio. Playback is only on demand; an inaccessible original may not play. No queue edits or history/scrobbles are intended for previews. The main local player is temporarily paused and resumed if still on the same paused track; remote devices are not paused.
- My uploads reads private library pages; the website button opens the official YouTube Music uploader for authorized audio. After processing, refresh uploads, select and preview the desired row. Resolve using the private upload client before inserting it, verify ordering before removing the old occurrence. Native upload and automatic external downloading are still pending. Test this path with a real signed-in account before considering it stable.
- Desktop playlist mouse selection now comes from the same track context menu as other actions. The clicked occurrence is checked immediately. Mouse movement starts drag even after a stationary hold. Android retains native touch long-press behavior.

## Extended metadata and cross-device roadmap
- Desktop display overrides add album, release year and private plain-text lyrics, retaining legacy title/artist overrides. Do not retain the old catalog album link after a changed album name. Custom text appears in Lyrics, with the regular provider search restored when cleared.
- Actual YouTube playlist order already belongs to the account; a fresh Android playlist should receive the new order. Device Link already exchanges playback position and queue for paired devices, including Android, but live handoff needs smoke testing on Plus builds. Unlimited local metadata edits and artwork are **not currently synced**; these overrides must not be written to YouTube catalog metadata.
- Next: a shared versioned override record keyed by account + catalog/upload ID, with edit timestamp/tombstone, individual field merges, opt-in transport via paired devices, and a private artwork blob transfer with size/checksum bounds. Store/migrate desktop local overrides and add an Android overlay and editing UI; test offline edits, deletion, conflicts, account changes, and deduplication. No credentials, original audio files, or lyrics should be published to a public service. The native music upload flow must separately verify the actual uploaded recording before offering replacement.

## Native file upload (desktop preview)
- Drop supported audio files into the app or select them from the Uploads library or repair dialog. Review the file names, sizes and signed-in account; nothing is sent before confirming. MP3/FLAC/M4A/OGG/WMA, up to 300 MB per file, one at a time. Files are read into memory and the originals are not changed.
- Use the signed-in YouTube Music resumable music-upload flow with a fixed Google start URL, validated HTTPS upload host and a stable authentication snapshot. Abort if the account changes before sending audio. Brand channel upload is not supported. No remote URLs or automated retries are accepted.
- The upload acknowledgment means submitted for processing, not a confirmed playable track. Refresh My uploads and select the recording after it appears; ordered replacement still requires private stream resolution and occurrence verification. Live upload and playback testing on a personal account is pending.
