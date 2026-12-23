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

// Match Unicode titles, including compact spellings such as BIGWAVE and METROPOLIS.exe.
const compact = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
export function relevance(query: string, title: string, detail = ''): number {
    const terms = query.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    if (!terms.length) return 0;
    const t = compact(title), d = compact(detail), q = terms.join('');
    if (t === q) return 6;
    if (t.includes(q)) return 5;
    if (terms.every(term => t.includes(term))) return 4;
    if (terms.every(term => t.includes(term) || d.includes(term))) return 3;
    return 0;
}
export function rankSongs(rows: SongItem[], query: string): SongItem[] {
    return [...rows].sort((a,b) => relevance(query,b.title,b.artists) - relevance(query,a.title,a.artists));
}
export function bestSearchTop(mixed: SearchResults, songs: SongItem[], videos: SongItem[], query: string): BrowseItem | undefined {
    const top = mixed.top[0];
    const score = (c: BrowseItem) => relevance(query,c.title,c.subtitle);
    const candidates: BrowseItem[] = [...mixed.top, ...mixed.songs, ...mixed.albums, ...mixed.artists, ...mixed.playlists,
        ...[...songs,...videos].map((s): BrowseItem => ({kind:'song',id:s.video_id,title:s.title,subtitle:s.artists,
            thumbnail:s.thumbnail,duration:s.duration,albumId:s.album_id,artistRuns:s.artist_runs,isVideo:s.is_video,isUpload:s.is_upload}))];
    const best = candidates.reduce<BrowseItem | undefined>((a,b) => !a || score(b) > score(a) ? b : a, top);
    return best && score(best) >= 3 && (!top || score(top) < 3) ? best : top;
}
