<script lang="ts">
	import { onDestroy } from 'svelte';
	import * as api from '$lib/api';
	import { personal, auth, openPlayer, openAddToPlaylist, playback } from '$lib/player.svelte';
	import { t } from '$lib/i18n.svelte';
	import { displayedSong } from '$lib/track-metadata.svelte';
	import { relevance } from '$lib/search-results';
	import { Button } from '$lib/components/ui/button';
	import TrackRow from './TrackRow.svelte';

	import { mergeSaved } from '$lib/personal';
	import { LibraryIndex, type Entry } from '$lib/library-index';
	let query = $state('');
	let entries = $state.raw<Entry[]>([]);
	let running = $state(false);
	let scanned = $state(0);
	let failures = $state(0);
	let started = $state(false);
	let limit = $state(100);
	let generation = 0;
	const matches = $derived(query.trim() ? entries.filter(({variants}) => variants.some(song => {
		const display = displayedSong(song);
		return relevance(query, display.title, [display.artists, display.album].filter(Boolean).join(' ')) > 0 ||
			relevance(query, song.title, [song.artists,song.album].filter(Boolean).join(' ')) > 0;
	})) : []);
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
		const found = new LibraryIndex();
		const seen = new Set<string>();
		running = true; started = true; entries = []; scanned = 0; failures = 0;
		function add(items: api.SongItem[], label: string, id = 'local', album = false) {
			if (!current()) return;
			const playlist = album || id === 'local' || id === api.LIBRARY_SONGS_ID || id === api.LIBRARY_UPLOADS_ID ? undefined : id;
			found.add(items, { id, label, playlist });
			entries = found.results();
		}
		async function source(id: string, label: string, album = false) {
			if (!current() || seen.has(id)) return;
			seen.add(id);
			try {
				let page = album ? await api.getAlbum(id) : await api.getPlaylist(id);
				add(page.items,label,id,album);
				let token = page.continuation;
				const tokens = new Set<string>();
				while (current() && token) {
					if (tokens.has(token)) throw Error('Repeated continuation');
					tokens.add(token);
					const next = await api.getPlaylistMore(token);
					add(next.items,label,id,album); token = next.continuation;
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
				const lists = mergeSaved(personal, await api.getLocalPlaylists(), 'playlist');
				for (const list of lists) {
					if (!current()) return;
					if (list.kind === 'playlist') await source(list.id,list.title);
				}
			} catch { if (current()) failures++; }
			if (current() && auth.account?.signedIn) {
				try {
					for (const list of await api.getLibrary()) {
						if (!current()) return;
						if (list.kind === 'playlist') await source(list.id,list.title);
					}
				} catch { if (current()) failures++; }
			}
			if (current()) {
				try {
					for (const album of mergeSaved(personal, auth.account?.signedIn ? await api.getLibraryAlbums() : [], 'album')) {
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
			<div class="ml-12 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
				{#each entry.sources as source (source.id)}
					{#if source.playlist}
						<a class="text-primary underline underline-offset-2" href={`/playlist/${encodeURIComponent(source.playlist)}?track=${encodeURIComponent(source.target)}`}>{source.label}</a>
					{:else}
						<span>{source.label}</span>
					{/if}
				{/each}
			</div>
		</div>
	{/each}
	{#if matches.length > limit}<Button variant="outline" onclick={() => limit += 100}>{t('common.show_more')}</Button>{/if}
</div>
