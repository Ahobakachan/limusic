import { invoke } from '@tauri-apps/api/core';
import { artworkSnapshot, mergeArtwork, type StoredArtwork } from './track-artwork.svelte';
import { metadataSnapshot, stageMetadataMerge, syncImportMetadata } from './track-metadata.svelte';
import { BACKUP_FORMAT, BACKUP_VERSION, MAX_BACKUP_BYTES, MAX_COVER_BYTES, decodeCover, parseMetadataBackup,
	type ArtworkRecord, type MetadataBackup, type MergePolicy } from './metadata-backup';

function encode(blob: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(blob);
	});
}
export async function exportMetadataBackup(): Promise<boolean> {
	const metadata = metadataSnapshot();
	const covers = await artworkSnapshot();
	const artwork: ArtworkRecord[] = [];
	let size = new TextEncoder().encode(JSON.stringify(metadata)).byteLength;
	for (const { id, blob } of covers) {
		if (blob.type !== 'image/jpeg' || blob.size > MAX_COVER_BYTES) throw new Error('Unsupported stored cover');
		size += 4 * Math.ceil(blob.size / 3) + id.length * 4 + 128;
		if (size > MAX_BACKUP_BYTES) throw new Error('Metadata backup exceeds 128 MiB.');
		artwork.push({ id, jpeg: await encode(blob) });
	}
	const backup = parseMetadataBackup({ format: BACKUP_FORMAT, version: BACKUP_VERSION,
		exportedAt: Date.now(), metadata, artwork });
	const bytes = new TextEncoder().encode(JSON.stringify(backup));
	if (bytes.byteLength > MAX_BACKUP_BYTES) throw new Error('Metadata backup exceeds 128 MiB.');
	return invoke<boolean>('save_metadata_backup', bytes);
}

/** Fully parse and decode all images before allowing the user to confirm a restore. */
export async function readMetadataBackup(file: File): Promise<{ backup: MetadataBackup; covers: StoredArtwork[] }> {
	if (!file.size || file.size > MAX_BACKUP_BYTES) throw new Error('Metadata backup must be smaller than 128 MiB.');
	const backup = parseMetadataBackup(JSON.parse(await file.text()));
	const covers: StoredArtwork[] = [];
	for (const { id, jpeg } of backup.artwork) {
		const blob = new Blob([decodeCover(jpeg)], { type: 'image/jpeg' });
		const bitmap = await createImageBitmap(blob);
		try {
			if (bitmap.width < 1 || bitmap.height < 1 || bitmap.width !== bitmap.height || bitmap.width > 720)
				throw new Error('Unsupported backup artwork dimensions');
		} finally { bitmap.close(); }
		covers.push({ id, blob });
	}
	return { backup, covers };
}

export async function restoreMetadataBackup(preview: Awaited<ReturnType<typeof readMetadataBackup>>, policy: MergePolicy) {
	const result = await mergeArtwork(preview.covers, policy, () => stageMetadataMerge(preview.backup.metadata, policy));
	// Keep the importer in sync after both stores commit; retry at normal app initialization if IPC fails.
	let matcherSynced = true;
	try { await syncImportMetadata(); } catch { matcherSynced = false; }
	return { metadata: result.metadata.count, artwork: result.artwork, matcherSynced };
}
