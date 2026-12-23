import { BACKUP_FORMAT, BACKUP_VERSION, parseMetadataBackup, selectedRecords, decodeCover } from './metadata-backup.ts';
function ok(value: unknown, message: string) { if (!value) throw new Error(message); }
function rejects(fn: () => unknown) { let failed = false; try { fn(); } catch { failed = true; } ok(failed, 'accepted invalid backup'); }
// Framing only: actual image decoding is also mandatory before any restore writes.
const jpegHeader = [0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 16, 0, 16, 1, 1, 0x11, 0, 0xff, 0xd9];
const jpeg = btoa(String.fromCharCode(...jpegHeader));
const value = { title: 'Track', artists: 'A & B', year: '2024', album: 'Album', lyrics: 'line\nline',
	artistCredits: [{text:'A', id:'UCabcdefghijklmnopqrstuv'}, {text:'B'}] };
const backup = { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: 123,
	metadata: [{ id: 'song', value }, { id: 'LOCAL:C:\\Music\\track.mp3', value }], artwork: [{ id: 'song', jpeg }] };
const parsed = parseMetadataBackup(JSON.parse(JSON.stringify(backup)));
ok(JSON.stringify(parsed.metadata[0].value) === JSON.stringify({title:value.title, artists:value.artists, artistCredits:value.artistCredits, album:value.album, year:value.year, lyrics:value.lyrics}), 'roundtrip tags');
ok(parsed.artwork[0].jpeg === jpeg && decodeCover(jpeg).length === jpegHeader.length, 'roundtrip cover framing');
ok(selectedRecords(parsed.metadata, new Set(['song']), 'keep').length === 1, 'keep current');
ok(selectedRecords(parsed.metadata, new Set(['song']), 'replace').length === 2, 'explicit replace');
rejects(() => parseMetadataBackup({...backup, version: 2}));
rejects(() => parseMetadataBackup({...backup, metadata: [backup.metadata[0], backup.metadata[0]]}));
rejects(() => parseMetadataBackup({...backup, metadata: [{id:'__proto__', value}]}));
rejects(() => parseMetadataBackup({...backup, metadata: [{id:'song', value:{...value, year:'bad'}}]}));
rejects(() => parseMetadataBackup({...backup, metadata: [{id:'song', value:{...value, artistCredits:[{text:'A',id:'evil'}]}}]}));
rejects(() => parseMetadataBackup({...backup, artwork: [{id:'song', jpeg:'PHN2Zz4='}]}));
rejects(() => decodeCover(btoa(String.fromCharCode(...jpegHeader.map((v, i) => i === 7 || i === 9 ? 0xff : v)))));
ok(!('cookie' in parseMetadataBackup({...backup, metadata: [{id:'song',value:{...value,cookie:'secret'}}]}).metadata[0].value), 'unknown field not carried');
console.log('ok: portable metadata format, validation, and non-destructive merge');
