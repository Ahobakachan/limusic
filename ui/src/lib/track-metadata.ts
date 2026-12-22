import type { ArtistRun, BrowseItem, SongItem, NowPlaying } from './api';
import { displayTitle } from './displayTitle.ts';

export interface TrackOverride {
	title: string;
	artists: string;
	artistId?: string;
	/** Explicit separately bound artist credits; old single-artist overrides still load. */
	artistCredits?: ArtistRun[];
	album?: string;
	year?: string;
	lyrics?: string;
}
export interface DisplayTrack {
	title: string;
	artists: string;
	runs?: ArtistRun[];
	/** When the name has no verified channel, offer search rather than a false link. */
	searchArtist: boolean;
	inferred: boolean;
	album?: string;
	albumId?: string;
	year?: string;
}
type Source = Pick<SongItem, 'title' | 'artists' | 'artist_runs' | 'artist_id' | 'is_video' | 'is_upload' | 'album' | 'album_id' | 'year'>;

const nameKey = (name: string) => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
export const isChannelId = (id: string) => /^UC[A-Za-z0-9_-]{22}$/.test(id);

/** Each result is bound independently, separators are presentation only. */
export function creditRuns(credits: ArtistRun[]): ArtistRun[] {
	return credits.flatMap((credit, i) => i ? [{ text: ' & ' }, credit] : [credit]);
}

/** Preserve known individual channel links when opening an existing collaboration. */
export function creditsFromDisplay(display: DisplayTrack): ArtistRun[] {
	const credits = display.runs?.filter(r => r.id || !/^[\s&,·•]+$/.test(r.text) && !/^\s*(?:feat\.?|ft\.?|and|x)\s*$/i.test(r.text));
	return credits?.length ? credits.map(r => ({ text: r.text.trim(), id: r.id })) : [{ text: display.artists }];
}

export function validCredits(value: unknown): value is ArtistRun[] {
	return Array.isArray(value) && value.length <= 30 && value.every(r => r && typeof r.text === 'string' &&
		!!r.text.trim() && (r.id === undefined || (typeof r.id === 'string' && isChannelId(r.id))));
}

export function displayTrack(source: Source, override?: TrackOverride): DisplayTrack {
	const originalArtist = source.artists ?? '';
	const album = override?.album ?? source.album;
	const release = {
		album, albumId: album === source.album ? source.album_id : undefined,
		year: override?.year ?? source.year
	};

	const originalRuns = source.artist_runs?.length ? source.artist_runs :
		source.artist_id && originalArtist ? [{ text: originalArtist, id: source.artist_id }] : undefined;
	if (override) {
		const runs = override.artistCredits ? creditRuns(override.artistCredits) : override.artistId ? [{ text: override.artists, id: override.artistId }] :
			nameKey(override.artists) === nameKey(originalArtist) ? originalRuns : undefined;
		return {
			...release, title: override.title, artists: override.artists, runs,
			searchArtist: !!override.artists && !runs?.some(r => r.id), inferred: false
		};
	}
	const title = displayTitle(source.title);
	// A spaced dash is a common uploader convention. Require exactly one separator,
	// and never silently reassign a properly tagged album or an uploaded file's artist.
	const parts = title.split(/\s+[-–—]\s+/);
	const [artist, track] = parts.map(p => p.trim());
	if (parts.length === 2 && artist && track) {
		if (nameKey(artist) === nameKey(originalArtist)) {
			return { ...release, title: track, artists: originalArtist, runs: originalRuns,
				searchArtist: !originalRuns?.some(r => r.id), inferred: false };
		}
		if (!source.album && ((source.is_video && !source.is_upload) ||
			(source.is_upload && !originalArtist.trim()))) {
			return { ...release, title: track, artists: artist, searchArtist: true, inferred: true };
		}
	}
	return { ...release, title, artists: originalArtist, runs: originalRuns,
		searchArtist: !!originalArtist.trim() && !originalRuns?.some(r => r.id), inferred: false };
}

/** The queue row may know upload/album status that the player event lacks. Only use matching rows. */
export function nowTrackSource(now: NowPlaying, row?: SongItem | null): Source & { video_id: string } {
	const match = row?.video_id === now.videoId ? row : undefined;
	return {
		video_id: now.videoId, title: now.title, artists: now.artists,
		artist_runs: now.artistRuns ?? match?.artist_runs,
		artist_id: now.artistId ?? match?.artist_id,
		is_video: now.isVideo ?? match?.is_video, is_upload: match?.is_upload,
		album: now.album ?? match?.album ?? undefined, album_id: match?.album_id, year: match?.year
	};
}

/** Only an actual artist result with a real channel ID can be bound manually. */
export function matchingArtists(items: BrowseItem[]): BrowseItem[] {
	const seen = new Set<string>();
	return items.filter(item => {
		if (item.kind !== 'artist' || !isChannelId(item.id) || seen.has(item.id)) return false;
		seen.add(item.id);
		return true;
	});
}
