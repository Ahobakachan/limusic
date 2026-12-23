// Device-local display overrides. Never replace the raw SongItem, its IDs, scrobble data,
// source file tags, or YouTube metadata.
import { browser } from '$app/environment';
import { importSetMatchMetadata, type SongItem, type NowPlaying, type Lyrics } from './api';
import { selectedRecords, type MetadataRecord, type MergePolicy } from './metadata-backup';
import { displayTrack, isChannelId, nowTrackSource, validCredits, type TrackOverride } from './track-metadata';

const KEY = 'limusic-plus:track-metadata:v1';
function load(): Record<string, TrackOverride> {
	if (!browser) return {};
	try {
		const data: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
		return Object.fromEntries(Object.entries(data).filter(([, value]) =>
			value && typeof value.title === 'string' && typeof value.artists === 'string' &&
			(value.artistId === undefined || (typeof value.artistId === 'string' && isChannelId(value.artistId))) &&
			(value.artistCredits === undefined || validCredits(value.artistCredits)) &&
			(value.album === undefined || typeof value.album === 'string') &&
			(value.year === undefined || typeof value.year === 'string' && /^(?:[0-9]{4})?$/.test(value.year)) &&
			(value.lyrics === undefined || typeof value.lyrics === 'string' && value.lyrics.length <= 50000)));
	} catch { return {}; }
}
let overrides = $state<Record<string, TrackOverride>>(load());
export const metadataEditor = $state<{ song: SongItem | null; batch: SongItem[] | null }>({ song: null, batch: null });
export function trackOverride(id: string): TrackOverride | undefined {
	return Object.hasOwn(overrides, id) ? overrides[id] : undefined;
}
export function displayedSong(song: SongItem) {
	return displayTrack(song, trackOverride(song.video_id));
}
export function displayedNow(now: NowPlaying | null | undefined, row?: SongItem | null) {
	return now ? displayTrack(nowTrackSource(now, row), trackOverride(now.videoId)) : undefined;
}
export function saveOverride(id: string, value?: TrackOverride) {
	saveOverrides([[id, value]]);
}

export function saveOverrides(edits: Iterable<[string, TrackOverride | undefined]>) {
	const next = { ...$state.snapshot(overrides) };
	for (const [id, value] of edits) {
		if (value) Object.defineProperty(next, id, {value, enumerable:true, configurable:true, writable:true});
		else delete next[id];
	}
	// Persist before updating the view. A quota or disk error stays visible to the editor.
	localStorage.setItem(KEY, JSON.stringify(next));
	overrides = next;
	void syncImportMetadata().catch(() => {});
}

/** Plain-text, private lyrics never submitted to any provider. */
export function localLyrics(id: string): Lyrics | undefined {
	const text = trackOverride(id)?.lyrics;
	if (!text?.trim()) return undefined;
	return { source: 'Local', provider: 'local-override', synced: false, instrumental: false,
		lines: text.split(/\r?\n/).map(text => ({text})), pinned: true, offset_ms: 0 };
}

// The matching backend also works without this window (automatic updates). Mirror only the
// display fields relevant to recording identity, never lyrics, artwork or credentials.
let syncing: Promise<unknown> = Promise.resolve();
export function syncImportMetadata() {
	const edits = Object.fromEntries(Object.entries($state.snapshot(overrides)).map(([id,v]) =>
		[id, {title:v.title,artists:v.artists,album:v.album}]));
	const next = syncing.catch(() => {}).then(() => importSetMatchMetadata(edits));
	syncing = next;
	return next;
}

/** Snapshot of the device-local values for a portable backup, not the YouTube account. */
export function metadataSnapshot(): MetadataRecord[] {
	return Object.entries($state.snapshot(overrides)).map(([id, value]) => ({ id, value }));
}

/** Stage localStorage while the artwork transaction is open. If it aborts, restore exactly
 * what was there, unless another writer has changed the store in the meantime. */
export function stageMetadataMerge(records: MetadataRecord[], policy: MergePolicy) {
	const before = $state.snapshot(overrides);
	const incoming = selectedRecords(records, new Set(Object.keys(before)), policy);
	if (!incoming.length) return { count: 0, rollback: () => {} };
	const next = Object.fromEntries([...Object.entries(before), ...incoming.map(r => [r.id, r.value] as const)]);
	const previous = localStorage.getItem(KEY);
	const written = JSON.stringify(next);
	localStorage.setItem(KEY, written);
	overrides = next;
	return {
		count: incoming.length,
		rollback() {
			if (localStorage.getItem(KEY) !== written) throw new Error('Metadata changed during restore; check the current edits.');
			if (previous === null) localStorage.removeItem(KEY);
			else localStorage.setItem(KEY, previous);
			overrides = before;
		}
	};
}
