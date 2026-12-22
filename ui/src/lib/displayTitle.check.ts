import { displayTitle } from './displayTitle.ts';
for (const [source, expected] of [
	['Song (OFFICIAL AUDIO)', 'Song'],
	['Song [Official Music Video] (ALBUM 2026)', 'Song'],
	['Song (FULL ALBUM)', 'Song'],
	['Song (Live) [Official Video]', 'Song (Live)'],
	['Song (Remastered 2026)', 'Song (Remastered 2026)'],
	['Song (Official Audio) (Remix)', 'Song (Official Audio) (Remix)'],
	['(Official Audio)', '(Official Audio)'],
	['Song (Official Audio]', 'Song (Official Audio]'],
	['曲 [OFFICIAL AUDIO]', '曲']
]) {
	if (displayTitle(source) !== expected) throw new Error(`FAIL: ${source}`);
}
console.log('ok');
