import type { BrowseItem, SongItem } from './api';

export type CoverCandidate = { url: string; title: string; subtitle: string };
export function catalogCoverUrl(value: string | undefined): string | undefined {
	if (!value) return;
	try {
		const url = new URL(value);
		if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
			['lh3.googleusercontent.com', 'lh4.googleusercontent.com', 'lh5.googleusercontent.com',
				'lh6.googleusercontent.com', 'i.ytimg.com', 'yt3.googleusercontent.com'].includes(url.hostname))
			return url.href;
	} catch { /* Not a catalog image. */ }
}
export function collectCovers(albums: BrowseItem[], songs: SongItem[]): CoverCandidate[] {
	const seen = new Set<string>();
	const result: CoverCandidate[] = [];
	for (const item of [...albums.filter(a => a.kind === 'album').map(a => ({
		url: a.thumbnail, title: a.title, subtitle: a.subtitle ?? ''
	})), ...songs.map(s => ({ url: s.thumbnail, title: s.title, subtitle: [s.artists, s.album].filter(Boolean).join(' · ') }))]) {
		const url = catalogCoverUrl(item.url);
		if (!url) continue;
		const key = url.replace(/=(?:w\d+-h\d+|s\d+).*$/, '');
		if (seen.has(key)) continue;
		seen.add(key);
		result.push({ ...item, url });
	}
	return result.slice(0, 18);
}
