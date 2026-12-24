import { mergeVideoResults, mergeSongResults, relevance } from './search-results.ts';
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

// Mixed-first (All) preserves the signed-in ranking even when filtered ranking differs.
const first = mergeVideoResults([filtered], mixed, asSong, true);
equal(first.map(r => r.video_id), ['full-album', 'another']);
equal(first[1].duration, '42:00');

// Category order stays as returned; mixed-only songs are not silently lost.
const songA = card('first', false);
const songB = card('second', false);
const upload = {...card('upload', false), isUpload: true};
const mixedSongs = {...mixed, songs: [songA, songB, {...card('video')}, upload]};
const filteredSongs = [{...asSong(songB), duration:'3:42'}, asSong(songA)];
equal(mergeSongResults(filteredSongs, mixedSongs, asSong).map(r => r.video_id), ['second', 'first', 'upload']);
const allSongs = mergeSongResults(filteredSongs, mixedSongs, asSong, true);
equal(allSongs.map(r => r.video_id), ['first', 'second', 'upload']);
equal(allSongs[1].duration, '3:42');
equal(mergeSongResults([], mixedSongs, asSong).map(r => r.video_id), ['first', 'second', 'upload']);

// Unicode matching still serves local library search, not remote ranking.
equal(relevance('bigwave metropolis', 'ミカヅキBIGWAVE - METROPOLIS.exe [album]') > 0, true);
