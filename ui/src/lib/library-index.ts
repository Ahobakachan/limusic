import type { SongItem } from './api.ts';

export type Source = { id: string; label: string; playlist?: string; target: string };
export type Entry = { song: SongItem; sources: Source[]; variants: SongItem[] };

const normalize = (s = '') => s.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
const copy = (s: SongItem) => s.video_id.startsWith('LOCAL:') || s.is_upload;
const tolerance = 2;

function fingerprint(s: SongItem) {
	const title = normalize(s.title).replace(/\.(mp3|flac|m4a|opus|ogg|wav|aac|wma)$/, '').trim();
	const artist = normalize(s.artists);
	if (!title || !artist || !s.duration || !/^\d+(:[0-5]\d){1,2}$/.test(s.duration)) return;
	const seconds = s.duration.split(':').reduce((n, part) => n * 60 + Number(part), 0);
	if (!Number.isSafeInteger(seconds) || seconds <= 0) return;
	return { key: JSON.stringify([title, artist, !!s.is_video, !!s.explicit]), seconds };
}

type Candidate = { entry: Entry; seconds: number; album: string; year: string };
const edition = /\b(remaster(ed)?|live|remix|demo|acoustic|instrumental|radio edit|extended|mono|stereo|rework|karaoke|sped up|slowed)\b/i;
const compatible = (a: Candidate, b: Candidate) =>
	Math.abs(a.seconds - b.seconds) <= tolerance &&
	(a.album === b.album || ((!a.album || !b.album) && !edition.test(a.album || b.album))) &&
	(!a.year || !b.year || a.year === b.year);

export class LibraryIndex {
	private byId = new Map<string, Entry>();
	private buckets = new Map<string, Candidate[]>();

	add(items: SongItem[], source: Omit<Source, 'target'>) {
		for (const song of items) {
			const target = song.video_id;
			if (!target) continue;
			let entry = this.byId.get(target);
			if (!entry) {
				entry = { song, sources: [], variants: [song] };
				this.byId.set(target, entry);
				const match = fingerprint(song);
				if (match) {
					const bucket = this.buckets.get(match.key) ?? [];
					bucket.push({ entry, seconds: match.seconds, album: normalize(song.album), year: song.year ?? '' });
					this.buckets.set(match.key, bucket);
				}
			}
			if (!entry.sources.some(s => s.id === source.id)) entry.sources.push({ ...source, target });
		}
	}

	results(): Entry[] {
		const rows = new Map(this.byId);
		for (const bucket of this.buckets.values()) {
			if (bucket.length < 2) continue;
			// Different catalog IDs remain distinct. Associate a copy only with an unambiguous original.
			const originals = bucket.filter(c => !copy(c.entry.song));
			const groups = originals.map(c => [c]);
			const files: Candidate[][] = [];
			for (const file of bucket.filter(c => copy(c.entry.song)).sort((a,b) => a.seconds - b.seconds)) {
				const matches = originals.filter(c => compatible(c, file));
				const original = matches.length === 1 && !matches[0].entry.song.unavailable ? matches[0] : undefined;
				const group = original ? groups[originals.indexOf(original)] : undefined;
				// Check every member so 4:20, 4:22, 4:24 never collapse into a single row.
				if (group && group.every(c => compatible(c, file))) group.push(file);
				else {
					const other = files.find(g => g.every(c => compatible(c, file)));
					if (other) other.push(file);
					else files.push([file]);
				}
			}
			for (const group of [...groups, ...files]) {
				if (group.length < 2) continue;
				const song = group[0].entry.song;
				const sources = new Map<string, Source>();
				for (const {entry} of group) {
					if (entry.song !== song) rows.delete(entry.song.video_id);
					for (const s of entry.sources) if (!sources.has(s.id)) sources.set(s.id, s);
				}
				rows.set(song.video_id, { song, variants: group.map(c => c.entry.song), sources: [...sources.values()] });
			}
		}
		return [...rows.values()];
	}
}
