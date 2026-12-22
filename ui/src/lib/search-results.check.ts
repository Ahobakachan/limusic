import { mergeVideoResults } from './search-results.ts';
import type { BrowseItem, SearchResults, SongItem } from './api';

function equal(actual: unknown, expected: unknown) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
}

const card = (id: string, isVideo = true): BrowseItem => ({
    id, kind: 'song', title: id, isVideo
});
const asSong = (item: BrowseItem): SongItem => ({
    video_id: item.id, title: item.title, artists: ''
});
const mixed: SearchResults = {
    top: [card('full-album'), card('audio', false)],
    songs: [card('another'), card('full-album')],
    albums: [], artists: [], playlists: []
};
equal(mergeVideoResults([], mixed, asSong).map(r => r.video_id), ['full-album', 'another']);
const filtered = { ...asSong(card('another')), duration: '42:00' };
const result = mergeVideoResults([filtered], mixed, asSong);
equal(result.map(r => r.video_id), ['another', 'full-album']);
equal(result[0].duration, '42:00');
equal(result.every(r => r.is_video), true);
equal(mergeVideoResults([], { ...mixed, top: [], songs: [card('audio', false)] }, asSong), []);
