// Display only. Never pass this value to search, imports, scrobbling or playlist IDs.
// Match explicit uploader labels at the end, not meaningful subtitles like (Live).
const uploaderLabel = /\s*(?:\(\s*(?:official(?:\s+music)?\s+(?:audio|video)|full\s+album|album\s+\d{4})\s*\)|\[\s*(?:official(?:\s+music)?\s+(?:audio|video)|full\s+album|album\s+\d{4})\s*\])\s*$/i;

export function displayTitle(title: string): string {
	let cleaned = title.trimEnd();
	while (uploaderLabel.test(cleaned)) cleaned = cleaned.replace(uploaderLabel, '').trimEnd();
	return cleaned.trim() ? cleaned : title;
}
