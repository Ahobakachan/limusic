import type { ArtistRun, SongItem } from './api';
import { creditsFromDisplay, displayTrack, validCredits, type TrackOverride } from './track-metadata.ts';

export interface BatchMetadataPatch {
	/** Literal, case-sensitive replacement in the displayed title, not a regular expression. */
	title?: { find: string; replace: string };
	artists?: ArtistRun[];
	album?: string;
	year?: string;
}

export function uniqueMetadataSongs(songs: readonly SongItem[]): SongItem[] {
	const seen = new Set<string>();
	return songs.filter(s => {
		if (!s.video_id || seen.has(s.video_id)) return false;
		seen.add(s.video_id);
		return true;
	});
}

/** Compute all edits before committing anything. Untouched fields and specific artist links survive. */
export function batchMetadataChanges(
	songs: readonly SongItem[],
	getOverride: (id: string) => TrackOverride | undefined,
	patch: BatchMetadataPatch
): { song: SongItem; value: TrackOverride }[] {
	if (patch.title && !patch.title.find.trim()) throw new Error('Empty title search');
	if (patch.year !== undefined && !/^(?:[0-9]{4})?$/.test(patch.year)) throw new Error('Invalid year');
	if (patch.artists !== undefined && (!patch.artists.length || !validCredits(patch.artists))) throw new Error('Invalid artist credits');
	const changes: {song: SongItem; value: TrackOverride}[] = [];
	for (const song of uniqueMetadataSongs(songs)) {
		const old = getOverride(song.video_id);
		const displayed = displayTrack(song, old);
		const title = patch.title ? displayed.title.split(patch.title.find).join(patch.title.replace).trim() : displayed.title;
		if (title !== displayed.title && (!title || title.length > 500)) throw new Error('Invalid track title: ' + displayed.title);
		const artists = patch.artists?.map(r => r.text).join(' & ');
		const credits = patch.artists ?? creditsFromDisplay(displayed);
		const unchanged = title === displayed.title
			&& (patch.artists === undefined || (artists === displayed.artists &&
				JSON.stringify(credits) === JSON.stringify(creditsFromDisplay(displayed))))
			&& (patch.album === undefined || patch.album === (displayed.album ?? ''))
			&& (patch.year === undefined || patch.year === (displayed.year ?? ''));
		if (unchanged) continue;
		const value: TrackOverride = old ? { ...old } : {
			title: displayed.title, artists: displayed.artists,
			artistCredits: creditsFromDisplay(displayed).filter(c => !!c.text.trim())
		};
		value.title = title;
		if (patch.artists !== undefined) {
			value.artists = artists!;
			value.artistCredits = patch.artists.map(r => ({ ...r }));
			delete value.artistId;
		}
		if (patch.album !== undefined) value.album = patch.album;
		if (patch.year !== undefined) value.year = patch.year;
		changes.push({ song, value });
	}
	return changes;
}
