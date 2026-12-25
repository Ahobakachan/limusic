import type { SongItem } from './api.ts';

export type Source = { id: string; label: string; playlist?: string; target: string };
export type Entry = { song: SongItem; sources: Source[]; variants: SongItem[] };

const normalize = (s = '') => s.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
const copy = (s: SongItem) => s.video_id.startsWith('LOCAL:') || s.is_upload;

// Keep edition markers, artist credits, duration, album, year and video/explicit flags.
// Metadata can associate file copies with one recording, never two distinct catalog IDs.
function fingerprint(s: SongItem) {
	const title = normalize(s.title).replace(/\.(mp3|flac|m4a|opus|ogg|wav|aac|wma)$/, '').trim();
	const artist = normalize(s.artists);
	if (!title || !artist || !s.duration || !/^\d+(:\d{2}){1,2}$/.test(s.duration)) return;
	const seconds = s.duration.split(':').reduce((n, part) => n * 60 + Number(part), 0);
	if (!seconds) return;
	return JSON.stringify([title, artist, seconds, normalize(s.album), s.year ?? '', !!s.is_video, !!s.explicit]);
}

export class LibraryIndex {
	private byId = new Map<string, Entry>();
	private groups = new Map<string, Entry>();
	private catalog = new Map<string, Set<string>>();

	add(items: SongItem[], source: Omit<Source, 'target'>) {
		for (const song of items) {
			const target = song.video_id;
			if (!target) continue;
			let entry = this.byId.get(target);
			if (!entry) {
				entry = { song, sources: [], variants: [song] };
				this.byId.set(target, entry);
				const key = fingerprint(song);
				if (key && !copy(song)) {
					const ids = this.catalog.get(key) ?? new Set<string>();
					ids.add(target);
					this.catalog.set(key, ids);
				}
				if (key && copy(song)) {
					const group = this.groups.get(key);
					if (group) {
						group.variants.push(song);
						this.byId.set(target, group);
						entry = group;
					} else this.groups.set(key, entry);
				}
			}
			if (!entry.sources.some(s => s.id === source.id)) entry.sources.push({ ...source, target });
		}
	}

	results(): Entry[] {
		const rows = new Set(this.byId.values());
		for (const [key, files] of this.groups) {
			const ids = this.catalog.get(key);
			if (ids?.size !== 1) continue;
			const original = this.byId.get([...ids][0]);
			if (!original || original.song.unavailable) continue;
			rows.delete(files);
			rows.delete(original);
			rows.add({
				song: original.song,
				variants: [...original.variants, ...files.variants],
				sources: [...original.sources, ...files.sources.filter(f => !original.sources.some(s => s.id === f.id))]
			});
		}
		return [...rows];
	}
}
