// Portable, private metadata-only format. No credentials, playlist writes, audio or remote URLs.
// Kept separate from the upstream settings backup so an old general restore cannot erase edits.
import { isChannelId, validCredits, type TrackOverride } from './track-metadata.ts';

export const BACKUP_FORMAT = 'limusic-plus-metadata';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 128 * 1024 * 1024;
export const MAX_COVER_BYTES = 2 * 1024 * 1024;
const MAX_RECORDS = 100_000;
export type MetadataRecord = { id: string; value: TrackOverride };
export type ArtworkRecord = { id: string; jpeg: string };
export type MetadataBackup = {
	format: typeof BACKUP_FORMAT;
	version: typeof BACKUP_VERSION;
	exportedAt: number;
	metadata: MetadataRecord[];
	artwork: ArtworkRecord[];
};
export type MergePolicy = 'keep' | 'replace';
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, limit: number): v is string => typeof v === 'string' && v.length <= limit;
// A local recording ID may contain its original filesystem path. It is never interpreted as a path
// by this format; on another device the override applies only if that exact ID exists.
function validId(id: unknown): id is string {
	return text(id, 8192) && !!id.trim() && !/[\x00-\x1f\x7f]/.test(id) &&
		!['__proto__', 'constructor', 'prototype'].includes(id);
}
function optText(v: unknown, max: number) { return v === undefined || text(v, max); }
function override(v: unknown): TrackOverride {
	if (!record(v) || !text(v.title, 16384) || !text(v.artists, 16384) ||
		!optText(v.album, 16384) || !optText(v.lyrics, 50000) ||
		(v.year !== undefined && !(typeof v.year === 'string' && /^(?:[0-9]{4})?$/.test(v.year))) ||
		(v.artistId !== undefined && !(typeof v.artistId === 'string' && isChannelId(v.artistId))) ||
		(v.artistCredits !== undefined && (!validCredits(v.artistCredits) || v.artistCredits.some(c => c.text.length > 16384))))
		throw new Error('Invalid track metadata');
	// Allowlist fields, including independently bound artist credits.
	return {
		title: v.title, artists: v.artists,
		...(v.artistId !== undefined ? { artistId: v.artistId as string } : {}),
		...(v.artistCredits !== undefined ? { artistCredits: (v.artistCredits as NonNullable<TrackOverride['artistCredits']>).map(c => ({ text: c.text, ...(c.id ? { id: c.id } : {}) })) } : {}),
		...(v.album !== undefined ? { album: v.album as string } : {}),
		...(v.year !== undefined ? { year: v.year as string } : {}),
		...(v.lyrics !== undefined ? { lyrics: v.lyrics as string } : {})
	};
}
function rows<T>(v: unknown, map: (r: Record<string, unknown>, id: string) => T): T[] {
	if (!Array.isArray(v) || v.length > MAX_RECORDS) throw new Error('Invalid backup record list');
	const seen = new Set<string>();
	return v.map(row => {
		if (!record(row) || !validId(row.id) || seen.has(row.id)) throw new Error('Invalid or duplicate recording ID');
		seen.add(row.id);
		return map(row, row.id);
	});
}
/** Check JPEG frame dimensions before decoding; a tiny compressed file may declare a huge raster. */
function validJpegFrame(bytes: Uint8Array): boolean {
	let at = 2;
	while (at < bytes.length - 1) {
		if (bytes[at++] !== 0xff) return false;
		while (bytes[at] === 0xff) at++;
		const marker = bytes[at++];
		if (marker === 0xda || marker === 0xd9 || marker === undefined || at + 2 > bytes.length) return false;
		const length = bytes[at] * 256 + bytes[at + 1];
		if (length < 2 || at + length > bytes.length) return false;
		if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
			if (length < 8) return false;
			const height = bytes[at + 3] * 256 + bytes[at + 4];
			const width = bytes[at + 5] * 256 + bytes[at + 6];
			return width > 0 && width === height && width <= 720;
		}
		at += length;
	}
	return false;
}
export function decodeCover(jpeg: string): Uint8Array<ArrayBuffer> {
	if (!jpeg || jpeg.length > 4 * Math.ceil(MAX_COVER_BYTES / 3) ||
		jpeg.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(jpeg)) throw new Error('Invalid artwork encoding');
	const raw = atob(jpeg);
	if (raw.length < 4 || raw.length > MAX_COVER_BYTES ||
		raw.charCodeAt(0) !== 0xff || raw.charCodeAt(1) !== 0xd8 ||
		raw.charCodeAt(raw.length - 2) !== 0xff || raw.charCodeAt(raw.length - 1) !== 0xd9)
		throw new Error('Invalid JPEG artwork');
	const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
	if (!validJpegFrame(bytes)) throw new Error('Unsupported backup artwork dimensions');
	return bytes;
}
export function parseMetadataBackup(v: unknown): MetadataBackup {
	if (!record(v) || v.format !== BACKUP_FORMAT) throw new Error('Not a Limusic Plus metadata backup');
	if (v.version !== BACKUP_VERSION) throw new Error('Unsupported metadata backup version');
	if (typeof v.exportedAt !== 'number' || !Number.isSafeInteger(v.exportedAt) || v.exportedAt < 0 || v.exportedAt > 8.64e15)
		throw new Error('Invalid export date');
	return {
		format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: v.exportedAt,
		metadata: rows(v.metadata, (r, id) => ({ id, value: override(r.value) })),
		artwork: rows(v.artwork, (r, id) => {
			if (typeof r.jpeg !== 'string') throw new Error('Missing artwork');
			decodeCover(r.jpeg);
			return { id, jpeg: r.jpeg };
		})
	};
}
/** A backup is merged, never used to delete data missing from the file. */
export function selectedRecords<T extends { id: string }>(incoming: readonly T[], existing: ReadonlySet<string>, policy: MergePolicy): T[] {
	return incoming.filter(row => policy === 'replace' || !existing.has(row.id));
}
