import { musicFile, uploadFileError } from './music-upload';
import { auth, toast } from './player.svelte';
import { t } from './i18n.svelte';
import { uploadMusicBytes } from './api';
import { invalidateCachedPrefix } from './pagecache';

type UploadRow = { file: File; status: 'pending'|'sending'|'accepted'|'failed'; error?: string };
export const musicUpload = $state({open:false, busy:false, rows:[] as UploadRow[], accountEpoch:-1, accountName:'', revision:0});
export function openMusicUpload(files: File[] = []) {
	if (musicUpload.busy) return;
	if (!auth.account?.signedIn) { toast.error(t('plus_upload.sign_in')); return; }
	if (!musicUpload.open || musicUpload.accountEpoch !== auth.epoch) {
		musicUpload.rows = [];
		musicUpload.accountEpoch = auth.epoch;
		musicUpload.accountName = auth.account.name ?? '';
	}
	musicUpload.open = true;
	for (const file of files) {
		if (musicUpload.rows.some(row => row.file.name === file.name && row.file.size === file.size && row.file.lastModified === file.lastModified)) continue;
		const error = uploadFileError(file);
		musicUpload.rows.push({ file, status: error ? 'failed' : 'pending', error: error ? t(`plus_upload.${error}`) : undefined });
	}
}
export function handleMusicDrop(e: DragEvent) {
	const files = Array.from(e.dataTransfer?.files ?? []);
	if (!files.some(f => musicFile(f.name))) return false;
	e.preventDefault();
	openMusicUpload(files);
	return true;
}
export async function sendMusicUploads() {
	if (musicUpload.busy || musicUpload.accountEpoch !== auth.epoch || !auth.account?.signedIn) return;
	const accountEpoch = auth.epoch;
	musicUpload.busy = true;
	try {
		for (const row of musicUpload.rows) {
			if (row.status !== 'pending') continue;
			if (accountEpoch !== auth.epoch) break;
			row.status = 'sending';
			try {
				const bytes = new Uint8Array(await row.file.arrayBuffer());
				if (accountEpoch !== auth.epoch || !auth.account?.signedIn) throw new Error(t('plus_upload.account_changed'));
				await uploadMusicBytes(row.file.name, bytes);
				row.status = 'accepted';
				musicUpload.revision++;
				invalidateCachedPrefix('library:uploads');
			} catch(e) {
				row.status = 'failed'; row.error = String(e);
				// Don't retry: a lost response may mean YouTube accepted the file.
				break;
			}
		}
	} finally { musicUpload.busy = false; }
}
