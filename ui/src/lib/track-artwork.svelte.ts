// Local artwork is deliberately kept in IndexedDB, not localStorage or playlist data.
// Only mounted views receive object URLs; each one revokes its URL when it changes/unmounts.
import { browser } from '$app/environment';
import { SvelteMap } from 'svelte/reactivity';
import { catalogCoverUrl } from './cover-search';
import { thumb } from './thumb';
import { encodeChunk } from './metadata-sync';
import { digestBytes, compareMutation } from './metadata-mutation';
import { decodeCover, selectedRecords, type MergePolicy } from './metadata-backup';

const STORE = 'covers';
let dbPromise: Promise<IDBDatabase> | undefined;
function database() {
	if (!dbPromise) {
		dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open('limusic-plus-track-artwork', 1);
			request.onupgradeneeded = () => request.result.createObjectStore(STORE);
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		dbPromise.catch(() => { dbPromise = undefined; });
	}
	return dbPromise;
}
const revisions = new SvelteMap<string, number>();
let indexed = $state(false);
let indexPromise: Promise<void> | undefined;
function read<T>(request: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}
function ensureIndex() {
	if (!indexPromise) {
		indexPromise = database().then(async db => {
			const keys = await read(db.transaction(STORE).objectStore(STORE).getAllKeys());
			for (const key of keys) {
				if (typeof key === 'string') revisions.set(key, 1);
			}
			indexed = true;
		});
		indexPromise.catch(() => { indexPromise = undefined; });
	}
	return indexPromise;
}

export function useTrackArtwork(id: () => string | undefined) {
	let value = $state<{ id: string; url: string } | undefined>();
	$effect(() => {
		if (!browser) return;
		const key = id();
		if (!key) return;
		if (!indexed) {
			void ensureIndex().catch(() => {});
			return;
		}
		if (!revisions.get(key)) return;
		let disposed = false;
		let url: string | undefined;
		void database().then(db => read<Blob | undefined>(db.transaction(STORE).objectStore(STORE).get(key)))
			.then(blob => {
				if (disposed || !blob) return;
				url = URL.createObjectURL(blob);
				value = { id: key, url };
			}).catch(() => {});
		return () => {
			disposed = true;
			if (url) URL.revokeObjectURL(url);
			if (value?.url === url) value = undefined;
		};
	});
	return { get url() { return value?.id === id() ? value?.url : undefined; } };
}

async function changeUnlocked(id: string, cover?: Blob) {
	await ensureIndex();
	const db = await database();
	await new Promise<void>((resolve, reject) => {
		const tx = db.transaction(STORE, 'readwrite');
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
		tx.onabort = () => reject(tx.error ?? new Error('Artwork transaction aborted'));
		const store = tx.objectStore(STORE);
		if (cover) store.put(cover, id);
		else store.delete(id);
	});
	if (cover) revisions.set(id, (revisions.get(id) ?? 0) + 1);
	else revisions.delete(id);
}

let writes: Promise<unknown> = Promise.resolve();
function serialized<T>(run: () => Promise<T>): Promise<T> {
    const next = writes.catch(() => {}).then(run);
    writes = next;
    return next;
}
function change(id: string, cover?: Blob) {
    return serialized(() => changeUnlocked(id, cover));
}
export function compareAndSwapArtwork(id: string, baseHash: string|null, jpeg: string|null, allowed: () => boolean) {
    return serialized(async () => {
        if (!allowed()) return 'denied';
        const db = await database();
        const current = await read<Blob|undefined>(db.transaction(STORE).objectStore(STORE).get(id));
        const hash = (value:string) => digestBytes(new TextEncoder().encode(value));
        const existing = current ? await hash(encodeChunk(new Uint8Array(await current.arrayBuffer()))) : null;
        const desired = jpeg ? await hash(jpeg) : null;
        const result = compareMutation(existing,baseHash,desired);
        if (result !== 'write') return result;
        const blob = jpeg ? new Blob([decodeCover(jpeg)], {type:'image/jpeg'}) : undefined;
        if (blob) {
            const image = await createImageBitmap(blob);
            try { if (!image.width || image.width !== image.height || image.width > 720) return 'invalid'; }
            finally { image.close(); }
        }
        if (!allowed()) return 'denied';
        await changeUnlocked(id,blob);
        return 'applied';
    });
}

export const removeTrackArtwork = (id: string) => change(id);

export async function saveTrackArtwork(id: string, file: File) {
	// Decode and re-encode user-selected raster images: no SVG, remote URL, or copied file path.
	if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024)
		throw new Error('Choose a JPEG, PNG or WebP image up to 20 MB.');
	const bitmap = await createImageBitmap(file);
	try {
		const size = Math.min(720, bitmap.width, bitmap.height);
		if (!size || bitmap.width * bitmap.height > 64_000_000) throw new Error('Unsupported image dimensions.');
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = size;
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('Image processing unavailable.');
		const crop = Math.min(bitmap.width, bitmap.height);
		ctx.fillStyle = '#181818';
		ctx.fillRect(0, 0, size, size);
		ctx.drawImage(bitmap, (bitmap.width - crop) / 2, (bitmap.height - crop) / 2, crop, crop, 0, 0, size, size);
		const blob = await new Promise<Blob>((resolve, reject) =>
			canvas.toBlob(b => b ? resolve(b) : reject(new Error('Could not encode artwork.')), 'image/jpeg', 0.88));
		await change(id, blob);
	} finally { bitmap.close(); }
}

/** Fetch only a catalog image, without credentials or unvalidated redirects. Save actual bytes. */
export async function saveCatalogArtwork(id: string, value: string) {
	const url = catalogCoverUrl(value);
	if (!url) throw new Error('Unsupported artwork source.');
	const sized = catalogCoverUrl(thumb(url, 720)) ?? url;
	async function download(source: string) {
		const response = await fetch(source, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(20000) });
		if (!response.ok || !response.body) throw new Error('Artwork download failed.');
		const type = response.headers.get('content-type')?.split(';')[0] ?? '';
		if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) throw new Error('Unsupported artwork format.');
		const reader = response.body.getReader();
		const chunks: Uint8Array<ArrayBuffer>[] = [];
		let size = 0;
		try {
			while (true) {
				const { value, done } = await reader.read();
				if (done) break;
				size += value.byteLength;
				if (size > 20 * 1024 * 1024) throw new Error('Artwork is too large.');
				chunks.push(new Uint8Array(value));
			}
		} finally { await reader.cancel().catch(() => {}); }
		return new File(chunks, 'cover', { type });
	}
	let file: File;
	try { file = await download(sized); }
	catch (e) { if (sized === url) throw e; file = await download(url); }
	await saveTrackArtwork(id, file);
}

export type StoredArtwork = { id: string; blob: Blob };

/** Read the key and Blob arrays from the same IDB read transaction. */
export async function artworkSnapshot(): Promise<StoredArtwork[]> {
	const db = await database();
	const store = db.transaction(STORE).objectStore(STORE);
	const [keys, covers] = await Promise.all([read(store.getAllKeys()), read<Blob[]>(store.getAll())]);
	if (keys.length !== covers.length || keys.some(k => typeof k !== 'string') || covers.some(b => !(b instanceof Blob)))
		throw new Error('Invalid local artwork store');
	return covers.map((blob, i) => ({ id: keys[i] as string, blob }));
}

/** Apply covers in one transaction. Stage metadata only after the current keys have been read;
 * an IDB abort rolls it back. The modal prevents concurrent editing in the main window. */
async function mergeArtworkUnlocked<T extends { rollback: () => void }>(
	incoming: StoredArtwork[], policy: MergePolicy, stageMetadata: () => T
): Promise<{ artwork: number; metadata: T }> {
	await ensureIndex();
	const db = await database();
	return new Promise((resolve, reject) => {
		const tx = db.transaction(STORE, 'readwrite');
		const store = tx.objectStore(STORE);
		let applied: StoredArtwork[] = [];
		let staged: T | undefined;
		let failure: unknown;
		const keys = store.getAllKeys();
		keys.onsuccess = () => {
			try {
				applied = selectedRecords(incoming, new Set(keys.result.filter(k => typeof k === 'string') as string[]), policy);
				for (const { id, blob } of applied) store.put(blob, id);
				staged = stageMetadata();
			} catch (error) {
				failure = error;
				tx.abort();
			}
		};
		tx.oncomplete = () => {
			for (const { id } of applied) revisions.set(id, (revisions.get(id) ?? 0) + 1);
			if (staged) resolve({ artwork: applied.length, metadata: staged });
			else reject(new Error('Restore did not stage metadata'));
		};
		tx.onabort = () => {
			try { staged?.rollback(); }
			catch (error) { reject(new Error('Artwork restore failed and metadata rollback could not finish: ' + String(error))); return; }
			reject(failure ?? tx.error ?? new Error('Artwork restore aborted'));
		};
		// Unhandled request errors abort the transaction; onabort performs the rollback.
	});
}

export function mergeArtwork<T extends { rollback: () => void }>(
    incoming: StoredArtwork[], policy: MergePolicy, stageMetadata: () => T
): Promise<{ artwork: number; metadata: T }> {
    return serialized(() => mergeArtworkUnlocked(incoming, policy, stageMetadata));
}
