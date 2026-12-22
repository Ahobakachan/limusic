import { replacementSearchUrl } from './playlist-repair.ts';
function query(song: { artists: string; title: string }) {
	return new URL(replacementSearchUrl(song), 'https://test.invalid').searchParams.get('q');
}
if (query({ artists: 'Sui Uzi', title: 'Love Beyond the Lust' }) !== 'Sui Uzi Love Beyond the Lust') throw new Error('repair query loses metadata');
if (query({ artists: ' A & B ', title: ' C / D? ' }) !== 'A & B C / D?') throw new Error('repair query encoding');
if (query({ artists: '', title: 'Song' }) !== 'Song') throw new Error('artistless repair query');

import { addedReplacement, replacementCandidates } from './playlist-repair.ts';
import type { SongItem } from './api.ts';
const row = (id: string, occurrence: string, title = 'Song', artist = 'Artist'): SongItem => ({video_id:id,set_video_id:occurrence,title,artists:artist});
const old = row('old','1'), existing = row('new','2'), other = row('other','3');
const added = row('new','4');
const base = [old, existing, other];
if (addedReplacement(base,[old,existing,other,added],'new') !== added) throw Error('new duplicate occurrence must be identified');
if (addedReplacement(base,[existing,old,other,added],'new')) throw Error('external reorder must abort replacement');
if (addedReplacement(base,[old,existing,other,row('unrelated','4')],'new')) throw Error('wrong added video');
if (addedReplacement(base,[old,existing,other,existing],'new')) throw Error('repeated occurrence ID rejected');
if (addedReplacement(base,[old,existing,other,{...added,unavailable:true}],'new')) throw Error('unavailable candidate rejected');
const ranked=replacementCandidates(old,[row('wrong','a','Different','Other'),added,existing,old,{...other,unavailable:true}]);
if (ranked.length !== 2 || ranked[0] !== added) throw Error('rank/dedupe playable catalog alternatives');
console.log('ok: replacement occurrence safety and ranking');
