/** Keep both artist and title in the search; never turn a repair action into a playlist write. */
export function replacementSearchUrl(song: { artists: string; title: string }): string {
	const q = [song.artists.trim(), song.title.trim()].filter(Boolean).join(' ');
	return `/search?${new URLSearchParams({ q })}`;
}

import type { SongItem } from './api.ts';
/** The add may append a new duplicate. Identify only the new occurrence, never an old copy. */
export function addedReplacement(before: SongItem[], after: SongItem[], videoId: string): SongItem | undefined {
	const ids = before.map(r => r.set_video_id);
	const known = new Set(ids);
	if (ids.some(id => !id) || known.size !== ids.length || after.length !== before.length + 1 ||
		after.some(r => !r.set_video_id) || new Set(after.map(r => r.set_video_id)).size !== after.length) return;
	const added = after.filter(r => !known.has(r.set_video_id));
	const unchanged = after.filter(r => known.has(r.set_video_id));
	if (added.length !== 1 || added[0].video_id !== videoId || added[0].unavailable ||
		unchanged.some((r,i) => r.set_video_id !== before[i].set_video_id || r.video_id !== before[i].video_id)) return;
	return added[0];
}

/** Candidate search ranking is only a suggestion; the user must choose the actual recording. */
export function replacementCandidates(original: SongItem, rows: SongItem[]): SongItem[] {
	const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
	const score = (r: SongItem) => {
		const title = norm(r.title), target = norm(original.title);
		const artist = norm(r.artists), wanted = norm(original.artists);
		return (title === target ? 60 : title.includes(target) ? 30 : 0) +
			(wanted && artist === wanted ? 30 : wanted && artist.includes(wanted) ? 15 : 0);
	};
	const seen = new Set<string>();
	return rows.filter(r => {
		if (!r.video_id || r.video_id === original.video_id || r.unavailable || seen.has(r.video_id)) return false;
		seen.add(r.video_id); return true;
	}).sort((a,b) => score(b)-score(a));
}

export type RepairIssue = { key: string; song: SongItem; index: number; status: 'flagged' | 'refused'; reason?: string };
export type RepairChoice = { original: SongItem; candidate: SongItem };

export function flaggedIssues(rows: SongItem[]): RepairIssue[] {
	return rows.flatMap((song, index) => song.unavailable
		? [{ key: song.set_video_id ?? `index:${index}`, song, index, status: 'flagged' as const }] : []);
}

const normalized = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const clearLabels = (s: string) => s.replace(/\s*[([\{](?:official (?:audio|video|music video)|lyrics?|visualizer|audio|hd|4k)[)\]}]\s*/gi, ' ').trim();
function durationSecs(s?: string) {
	if (!s || !/^\d+(?::\d{2}){1,2}$/.test(s)) return null;
	return s.split(':').reduce((n, p) => n * 60 + Number(p), 0);
}

/** Preselect only near-identical metadata, with duration. Different live/remix versions are
 * intentionally not treated as exact. A user still confirms the batch explicitly. */
export function highConfidenceReplacement(original: SongItem, candidates: SongItem[]): SongItem | undefined {
	const duration = durationSecs(original.duration);
	const title = normalized(clearLabels(original.title)), artist = normalized(original.artists);
	if (duration === null || !title || !artist) return;
	return candidates.find(c => {
		const d = durationSecs(c.duration);
		return !!c.video_id && c.video_id !== original.video_id && !c.unavailable
			&& normalized(clearLabels(c.title)) === title && normalized(c.artists) === artist
			&& d !== null && Math.abs(d - duration) <= 4;
	});
}
