import type { BrowseItem, SongItem } from './api';

export function copyDropAllowed(
	target: BrowseItem | undefined, sourceId: string, songs: readonly SongItem[],
	isLocalPlaylist: (id: string) => boolean, isLocalSong: (id: string) => boolean
): boolean {
	return !!target && target.kind === 'playlist' && target.id !== sourceId &&
		!!songs.length && songs.every(s => !!s.video_id && !s.unavailable &&
			(isLocalPlaylist(target.id) || !isLocalSong(s.video_id)));
}
