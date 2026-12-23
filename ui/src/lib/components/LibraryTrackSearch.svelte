<script lang="ts">
	import { onDestroy } from 'svelte';
	import * as api from '$lib/api';
	import { auth, openPlayer, openAddToPlaylist, playback } from '$lib/player.svelte';
	import { t } from '$lib/i18n.svelte';
	import { displayedSong } from '$lib/track-metadata.svelte';
	import { relevance } from '$lib/search-results';
	import { Button } from '$lib/components/ui/button';
	import TrackRow from './TrackRow.svelte';

	type Entry = { song: api.SongItem; sources: string[] };
	let query = $state('');
	let entries = $state.raw<Entry[]>([]);
	let running = $state(false);
	let scanned = $state(0);
	let failures = $state(0);
	let started = $state(false);
	let limit = $state(100);
	let generation = 0;
	const matches = $derived(query.trim() ? entries.filter(({song}) => {
		const display = displayedSong(song);
		return relevance(query, display.title, [display.artists, display.album].filter(Boolean).join(' ')) > 0 ||
			relevance(query, song.title, [song.artists,song.album].filter(Boolean).join(' ')) > 0;
	}) : []);
	$effect(() => { query; limit = 100; });
	$effect(() => {
		auth.epoch;
		generation++;
		entries = []; running = false; started = false; scanned = 0; failures = 0;
	});
	onDestroy(() => { generation++; });

	async function scan() {
		const g = ++generation, epoch = auth.epoch;
		const current = () => g === generation && auth.epoch === epoch;
		const found = new Map<string,Entry>();
		const seen = new Set<string>();
		running = true; started = true; entries = []; scanned = 0; failures = 0;
		function add(items: api.SongItem[], source: string) {
			if (!current()) return;
			for (const song of items) {
				if (!song.video_id) continue;
				const prev = found.get(song.video_id);
				if (!prev) found.set(song.video_id, {song,sources:[source]});
				else if (!prev.sources.includes(source)) prev.sources.push(source);
			}
			entries = [...found.values()];
		}
		async function source(id: string, label: string, album = false) {
			if (!current() || seen.has(id)) return;
			seen.add(id);
			try {
				let page = album ? await api.getAlbum(id) : await api.getPlaylist(id);
				add(page.items,label);
				let token = page.continuation;
				const tokens = new Set<string>();
				while (current() && token) {
					if (tokens.has(token)) throw Error('Repeated continuation');
					tokens.add(token);
					const next = await api.getPlaylistMore(token);
					add(next.items,label); token = next.continuation;
				}
			} catch { if (current()) failures++; }
			finally { if (current()) scanned++; }
		}
		try {
			try { const local = await api.getLocalLibrary(); add(local.songs,t('library.local_tab')); }
			catch { if (current()) failures++; }
			if (!current()) return;
			if (auth.account?.signedIn) {
				await source(api.LIKED_MUSIC_ID,t('plus_library.liked'));
				await source(api.LIBRARY_SONGS_ID,t('library.songs_tab'));
				await source(api.LIBRARY_UPLOADS_ID,t('library.uploads_tab'));
			}
			if (!current()) return;
			try {
				const lists = await (auth.account?.signedIn ? api.getLibrary() : api.getLocalPlaylists());
				for (const list of lists) {
					if (!current()) return;
					if (list.kind === 'playlist' && list.id !== api.ON_REPEAT_ID) await source(list.id,list.title);
				}
			} catch { if (current()) failures++; }
			if (current() && auth.account?.signedIn) {
				try {
					for (const album of await api.getLibraryAlbums()) {
						if (!current()) return;
						if (album.kind === 'album') await source(album.id,album.title,true);
					}
				} catch { if (current()) failures++; }
			}
		} finally { if (current()) running = false; }
	}
	function play(i: number) {
		openPlayer();
		void api.playPlaylist(matches.map(e => e.song), i, undefined, t('plus_library.title'));
	}
</script>

<div class="flex flex-col gap-3">
	<div class="flex flex-wrap gap-2">
		<input class="min-w-0 flex-1 rounded-lg border bg-background px-3 py-2" bind:value={query}
			placeholder={t('plus_library.placeholder')} aria-label={t('plus_library.title')}
			onkeydown={e => { if (e.key === 'Enter' && !running && query.trim() && !started) void scan(); }} />
		<Button disabled={running || !query.trim()} onclick={scan}>{t(started ? 'plus_library.refresh' : 'plus_library.scan')}</Button>
		{#if running}<Button variant="outline" onclick={() => { generation++; running=false; failures++; }}>{t('common.cancel')}</Button>{/if}
	</div>
	{#if started}
		<p class="text-sm text-muted-foreground" role="status">{t(running ? 'plus_library.scanning' : 'plus_library.results', {count: matches.length, scanned})}
			{#if failures} · {t('plus_library.partial', {count: failures})}{/if}</p>
	{:else}<p class="text-sm text-muted-foreground">{t('plus_library.hint')}</p>{/if}
	{#each matches.slice(0,limit) as entry,i (entry.song.video_id)}
		<div>
			<TrackRow song={entry.song} index={i} lazy active={playback.now?.videoId === entry.song.video_id}
				onplay={() => play(i)} onAdd={() => openAddToPlaylist(entry.song)} />
			<p class="ml-12 truncate text-xs text-muted-foreground" title={entry.sources.join(' · ')}>{entry.sources.join(' · ')}</p>
		</div>
	{/each}
	{#if matches.length > limit}<Button variant="outline" onclick={() => limit += 100}>{t('common.show_more')}</Button>{/if}
</div>
