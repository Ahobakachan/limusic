export const MAX_MUSIC_UPLOAD = 300 * 1024 * 1024;
export const MUSIC_EXTENSIONS = /\.(flac|mp3|m4a|ogg|wma)$/i;
export const musicFile = (name: string) => MUSIC_EXTENSIONS.test(name);
export function uploadFileError(file: {name:string; size:number}): 'format'|'size'|undefined {
	if (!musicFile(file.name)) return 'format';
	if (!Number.isFinite(file.size) || file.size <= 0 || file.size > MAX_MUSIC_UPLOAD) return 'size';
}
