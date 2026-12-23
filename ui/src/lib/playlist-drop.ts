import type { BrowseItem, SongItem } from './api';

export function copyDropAllowed(
	target: BrowseItem | undefined, sourceId: string, songs: readonly SongItem[],
	isLocalPlaylist: (id: string) => boolean, isLocalSong: (id: string) => boolean
): boolean {
	return !!target && target.kind === 'playlist' && target.id !== sourceId &&
		!!songs.length && songs.every(s => !!s.video_id && !s.unavailable &&
			(isLocalPlaylist(target.id) || !isLocalSong(s.video_id)));
}

/** Single-row gestures have no dependency on checkbox state or selection keys.
 * Both single and group reorder use occurrence IDs, never a mutable row index. */
export function playlistDragPlan(
	row: SongItem, canReorder: boolean, canCopy: boolean,
	group?: { songs: readonly SongItem[]; ids: ReadonlySet<string> | null; ready: boolean }
): { songs: SongItem[]; reorderIds: ReadonlySet<string>; copy: boolean } | null {
	if (group && !group.ready) return null;
	const songs = group ? [...group.songs] : [row];
	const ids = group ? group.ids : row.set_video_id ? new Set([row.set_video_id]) : null;
	const reorderIds = canReorder && row.set_video_id && ids?.has(row.set_video_id) ? ids : new Set<string>();
	const copy = canCopy && songs.length > 0 && songs.every(s => !!s.video_id && !s.unavailable);
	return reorderIds.size || copy ? { songs, reorderIds, copy } : null;
}
