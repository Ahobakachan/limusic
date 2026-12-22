import type { BrowseItem, SearchResults, SongItem } from './api';

/** Prefer richer filtered rows, but never lose unique videos returned by the mixed search.
 * Both endpoints already honor the hide-videos setting. */
export function mergeVideoResults(
    filtered: SongItem[],
    mixed: SearchResults,
    asSong: (item: BrowseItem) => SongItem
): SongItem[] {
    const seen = new Set<string>();
    const rows: SongItem[] = [];
    for (const row of [
        ...filtered,
        ...[...mixed.top, ...mixed.songs]
            .filter((item) => item.kind === 'song' && item.isVideo)
            .map(asSong)
    ]) {
        if (seen.has(row.video_id)) continue;
        seen.add(row.video_id);
        rows.push({ ...row, is_video: true });
    }
    return rows;
}
