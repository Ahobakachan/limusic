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
Run 51015609978 failed at checkDebugAarMetadata: around 30 dependencies require API 37 or newer. The API 36 fallback is incompatible. Earlier installation of platforms;android-37 failed even with channel 3. Investigate actual SDK package availability and compatible compileSdk/AGP; do not bypass AAR validation or blindly downgrade dependencies.
