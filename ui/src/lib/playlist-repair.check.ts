import { replacementSearchUrl } from './playlist-repair.ts';
function query(song: { artists: string; title: string }) {
	return new URL(replacementSearchUrl(song), 'https://test.invalid').searchParams.get('q');
}
if (query({ artists: 'Sui Uzi', title: 'Love Beyond the Lust' }) !== 'Sui Uzi Love Beyond the Lust') throw new Error('repair query loses metadata');
if (query({ artists: ' A & B ', title: ' C / D? ' }) !== 'A & B C / D?') throw new Error('repair query encoding');
if (query({ artists: '', title: 'Song' }) !== 'Song') throw new Error('artistless repair query');
