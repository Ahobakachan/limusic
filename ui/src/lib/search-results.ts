import type { BrowseItem, SearchResults, SongItem } from './api';

/** Preserve the primary endpoint's order and append unique results from the other.
 * Filtered rows normally have richer metadata; use them even when mixed results lead. */
function mergeRows(filtered: SongItem[], mixed: SongItem[], mixedFirst: boolean): SongItem[] {
    const richer = new Map(filtered.map(row => [row.video_id, row]));
    const seen = new Set<string>();
    const rows: SongItem[] = [];
    for (const row of mixedFirst ? [...mixed, ...filtered] : [...filtered, ...mixed]) {
        if (seen.has(row.video_id)) continue;
        seen.add(row.video_id);
        rows.push(richer.get(row.video_id) ?? row);
    }
    return rows;
}

/** All follows the signed-in mixed response; category tabs follow their filtered response.
 * Mixed-only videos are kept, including long videos absent from the filtered endpoint. */
export function mergeVideoResults(
    filtered: SongItem[],
    mixed: SearchResults,
    asSong: (item: BrowseItem) => SongItem,
    mixedFirst = false
): SongItem[] {
    const extra = [...mixed.top, ...mixed.songs]
        .filter(item => item.kind === 'song' && item.isVideo)
        .map(asSong);
    return mergeRows(filtered, extra, mixedFirst).map(row => ({ ...row, is_video: true }));
}

export function mergeSongResults(
    filtered: SongItem[],
    mixed: SearchResults,
    asSong: (item: BrowseItem) => SongItem,
    mixedFirst = false
): SongItem[] {
    const extra = mixed.songs.filter(item => item.kind === 'song' && !item.isVideo).map(asSong);
    return mergeRows(filtered, extra, mixedFirst);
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
