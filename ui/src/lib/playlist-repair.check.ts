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

import { flaggedIssues, highConfidenceReplacement } from './playlist-repair.ts';
const flagged = {...old, unavailable: true, duration:'3:10'};
const duplicateFlag = {...flagged, set_video_id:'different-occurrence'};
const foundIssues = flaggedIssues([flagged,other,duplicateFlag]);
if (foundIssues.length !== 2 || foundIssues[1].index !== 2 || foundIssues[0].key === foundIssues[1].key)
	throw Error('duplicate videos must be independent repair rows');
const exact = {...added, title:'Song (Official Audio)', duration:'3:12'};
const live = {...added, video_id:'live', title:'Song (Live)', duration:'3:10'};
const far = {...added, video_id:'far', duration:'4:10'};
if (highConfidenceReplacement(flagged,[live,far,exact]) !== exact) throw Error('exact candidate should be suggested');
if (highConfidenceReplacement(flagged,[live,far])) throw Error('live/length mismatches must not be preselected');
if (highConfidenceReplacement({...flagged,duration:undefined},[exact])) throw Error('no duration must require manual choice');
console.log('ok: batch issue identity and conservative suggestions');
