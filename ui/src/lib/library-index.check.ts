import { LibraryIndex } from './library-index.ts';
const check = (v: unknown) => { if (!v) throw Error('library index regression'); };
const index = new LibraryIndex();
const song = { title: 'Track', artists: 'Artist', duration: '5:00', video_id: 'a' };
const local = { ...song, video_id: 'LOCAL:C:/track.mp3', title: 'TRACK.mp3' };
const source = { id: 'list1', playlist: 'list1', label: 'Mix' };
index.add(Array(300).fill(song), source);
index.add([local, { ...local, video_id: 'LOCAL:D:/track.mp3' }], { ...source, id: 'list2', playlist: 'list2' });
index.add([{ ...song, is_upload: true, video_id: 'upload' }], { id: 'uploads', label: 'Uploads' });
const rows = index.results();
check(rows.length === 1 && rows[0].sources.length === 3);
check(rows[0].sources.find(s => s.id === 'list2')?.target === local.video_id);
index.add([{ ...song, title: 'Track (Live)', video_id: 'live' }, { ...song, video_id: 'remix', title: 'Track (Remix)' }], source);
check(index.results().length === 3);
index.add([{ ...song, video_id: 'b' }], source);
check(index.results().length === 5);
index.add([{ ...local, duration: '5:01', video_id: 'LOCAL:long' }, { ...local, album: 'Remaster', video_id: 'LOCAL:re' }], source);
check(index.results().length === 6);

const demo = { ...local, artists: 'Frou Frou', title: 'A New Kind Of Love (Demo)', duration: '4:20' };
const upload = { ...demo, video_id: 'u', is_upload: true, duration: '4:21', album: 'Collection' };
for (const reverse of [false, true]) {
	const search = new LibraryIndex();
	const pair = [demo, upload];
	for (const item of reverse ? pair.reverse() : pair) search.add([item], { id: item.video_id, label: item.video_id });
	search.add([upload], source);
	const hits = search.results();
	check(hits.length === 1 && hits[0].sources.length === 3);
	check(hits[0].sources.find(s => s.playlist === source.id)?.target === 'u');
	for (const title of ['A New Kind Of Love', 'A New Kind Of Love (Live)', 'A New Kind Of Love (Remix)']) {
		search.add([{ ...upload, title, video_id: title }], source);
	}
	check(search.results().length === 4);
}
for (const [duration, expected] of [['4:18',1], ['4:22',1], ['4:23',2], ['',2], ['4:60',2]] as const) {
	const search = new LibraryIndex();
	search.add([demo, { ...upload, duration }], source);
	check(search.results().length === expected);
}
const chain = new LibraryIndex();
chain.add([demo, { ...upload, duration: '4:22' }, { ...upload, video_id: 'other', duration: '4:24' }], source);
check(chain.results().length === 2);
