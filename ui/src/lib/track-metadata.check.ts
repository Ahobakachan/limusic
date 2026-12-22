import { displayTrack, matchingArtists, nowTrackSource, creditsFromDisplay, validCredits } from './track-metadata.ts';
const id = 'UC' + 'a'.repeat(22);
const other = 'UC' + 'b'.repeat(22);
function equal(a: unknown, b: unknown, label: string) {
	if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(label + ': ' + JSON.stringify(a));
}
const video = { title: 'BIGWAVE - METROPOLIS (FULL ALBUM)', artists: 'Reupload', artist_id: id, is_video: true };
const split = displayTrack(video);
equal([split.title, split.artists, split.runs, split.searchArtist, split.inferred],
	['METROPOLIS', 'BIGWAVE', undefined, true, true], 'uploader link is not reused');
const tagged = displayTrack({ title: 'Artist – Song (Live)', artists: 'Artist', artist_id: id, album: 'Release' });
equal([tagged.title, tagged.runs?.[0]?.id], ['Song (Live)', id], 'known artist retains link');
equal(displayTrack({ ...video, is_video: false }).title, 'BIGWAVE - METROPOLIS', 'official audio untouched');
equal(displayTrack({ ...video, is_upload: true }).artists, 'Reupload', 'upload tags respected');
equal(displayTrack({ ...video, is_upload: true, artists: '' }).artists, 'BIGWAVE', 'untagged upload');
equal(displayTrack({ ...video, title: 'One - Two - Three' }).title, 'One - Two - Three', 'ambiguous title left intact');
equal(displayTrack(video, { title: 'Whole album', artists: 'BIGWAVE', artistId: other }).runs?.[0]?.id, other, 'manual binding');
equal(displayTrack(video, { title: 'Whole album', artists: 'BIGWAVE' }).runs, undefined, 'manual rename clears uploader');
equal(matchingArtists([{ kind: 'artist', id, title: 'Artist' }, { kind: 'artist', id, title: 'Duplicate' }, { kind: 'song', id: other, title: 'Song' }]).length, 1, 'unique artist channels only');
const current = nowTrackSource({ videoId: 'v', title: 'Song', artists: 'Artist', streamClient: 'test' }, { video_id: 'other', title: 'Old', artists: 'Old', artist_id: id });
equal(current.artist_id, undefined, 'never borrow wrong queue row');
console.log('ok');

const collab = [{text:'Artist 1', id}, {text:'Artist 2', id:other}];
const duet = displayTrack(video, {title:'Song', artists:'Artist 1 & Artist 2', artistCredits:collab});
equal(duet.runs, [collab[0], {text:' & '}, collab[1]], 'both artist pages survive display');
equal(creditsFromDisplay(duet), collab, 'editor reopens with both bindings');
equal(validCredits(collab), true, 'valid collaborative artist ids');
equal(validCredits([{text:'Fake', id:'not-channel'}]), false, 'invalid stored channel rejected');
equal(creditsFromDisplay(displayTrack(video, {title:'Song', artists:'Artist 1', artistId:id})), [{text:'Artist 1', id}], 'legacy override migration');

const albumSource = {title:'Song', artists:'Artist', album:'Real album', album_id:'MPREoriginal', year:'1999'};
const extended = displayTrack(albumSource, {title:'Song',artists:'Artist',album:'My edition',year:'2001',lyrics:'Plain text'});
equal([extended.album,extended.albumId,extended.year], ['My edition',undefined,'2001'], 'edited album does not navigate to wrong album');
const oldFormat = displayTrack(albumSource, {title:'Changed title',artists:'Artist'});
equal([oldFormat.album,oldFormat.albumId,oldFormat.year], ['Real album','MPREoriginal','1999'], 'legacy override retains original album and year');
equal(displayTrack(albumSource,{title:'Song',artists:'Artist',album:'',year:''}).album, '', 'empty field can hide original album');
const fromQueue = nowTrackSource({videoId:'v',title:'Song',artists:'Artist',streamClient:'test'}, {video_id:'v',...albumSource});
equal([fromQueue.album_id,fromQueue.year], ['MPREoriginal','1999'], 'player inherits matching queue release metadata');
