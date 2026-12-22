/** Keep both artist and title in the search; never turn a repair action into a playlist write. */
export function replacementSearchUrl(song: { artists: string; title: string }): string {
	const q = [song.artists.trim(), song.title.trim()].filter(Boolean).join(' ');
	return `/search?${new URLSearchParams({ q })}`;
}
