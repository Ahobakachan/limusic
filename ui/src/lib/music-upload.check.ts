import { musicFile, uploadFileError, MAX_MUSIC_UPLOAD } from './music-upload.ts';
function eq(a:unknown,b:unknown) { if (a !== b) throw Error(`${a} != ${b}`); }
eq(musicFile('track.FLAC'),true);
eq(musicFile('track.csv'),false);
eq(musicFile('track.mp3.exe'),false);
eq(uploadFileError({name:'track.mp3',size:1}),undefined);
eq(uploadFileError({name:'track.flac',size:MAX_MUSIC_UPLOAD}),undefined);
eq(uploadFileError({name:'track.flac',size:MAX_MUSIC_UPLOAD+1}),'size');
eq(uploadFileError({name:'track.flac',size:0}),'size');
eq(uploadFileError({name:'track.zip',size:100}),'format');
console.log('ok: accepted formats and size bounds');
