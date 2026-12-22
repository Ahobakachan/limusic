<script lang="ts">
	import { untrack } from 'svelte';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { searchCards, type BrowseItem, type SongItem } from '$lib/api';
	import { t } from '$lib/i18n.svelte';
	import { useTrackArtwork, saveTrackArtwork, removeTrackArtwork } from '$lib/track-artwork.svelte';
	import { thumb } from '$lib/thumb';
	import { matchingArtists } from '$lib/track-metadata';
	import { displayedSong, saveOverride, trackOverride, metadataEditor } from '$lib/track-metadata.svelte';

	let { song }: { song: SongItem } = $props();
	const initial = untrack(() => displayedSong(song));
	let title = $state(initial.title);
	let artists = $state(initial.artists);
	// A single inferred name isn't allowed to inherit the uploader's channel.
	let artistId = $state(initial.runs?.length === 1 ? initial.runs[0].id : undefined);
	let candidates = $state<BrowseItem[]>([]);
	let searching = $state(false);
	let error = $state('');
	let searched = $state(false);
	const artwork = useTrackArtwork(() => song.video_id);
	let coverBusy = $state(false);
	let coverSaved = $state(false);
	async function changeCover(file?: File) {
		coverBusy = true; coverSaved = false; error = '';
		try {
			if (file) await saveTrackArtwork(song.video_id, file);
			else await removeTrackArtwork(song.video_id);
			coverSaved = true;
		} catch (e) { error = String(e); }
		finally { coverBusy = false; }
	}

	function close() { metadataEditor.song = null; }
	async function findArtist() {
		const q = artists.trim();
		if (!q || searching) return;
		searching = true;
		searched = false;
		error = '';
		candidates = [];
		try {
			const results = await searchCards(q, 'artists');
			if (artists.trim() === q) {
				candidates = matchingArtists(results).slice(0, 12);
				searched = true;
			}
		} catch (e) { error = String(e); }
		finally { searching = false; }
	}
	function selectArtist(item: BrowseItem) {
		artists = item.title;
		artistId = item.id;
		candidates = [];
		searched = false;
	}
	function save(reset = false) {
		error = '';
		try {
			saveOverride(song.video_id, reset ? undefined : {
				title: title.trim(), artists: artists.trim(), artistId: artists.trim() ? artistId : undefined
			});
			close();
		} catch (e) { error = String(e); }
	}
</script>

<Dialog.Root open onOpenChange={(open) => { if (!open) close(); }}>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>{t('plus_metadata.edit')}</Dialog.Title>
			<Dialog.Description>{t('plus_metadata.local_only')}</Dialog.Description>
		</Dialog.Header>
		<form class="flex flex-col gap-3" onsubmit={(e) => { e.preventDefault(); if (title.trim()) save(); }}>
			<div class="flex items-center gap-3">
				{#if artwork.url || song.thumbnail}
					<img src={artwork.url ?? thumb(song.thumbnail, 120)} alt="" class="size-20 rounded-md object-cover" />
				{:else}<div class="size-20 shrink-0 rounded-md bg-muted"></div>{/if}
				<div class="min-w-0 flex-1">
					<label class="text-sm font-medium">{t('plus_metadata.cover')}
						<input type="file" accept="image/jpeg,image/png,image/webp" disabled={coverBusy}
							class="mt-1 block w-full text-xs" onchange={(e) => {
								const file = e.currentTarget.files?.[0];
								e.currentTarget.value = '';
								if (file) void changeCover(file);
							}} />
					</label>
					{#if artwork.url}
						<Button type="button" variant="ghost" size="sm" disabled={coverBusy} onclick={() => changeCover()}>{t('plus_metadata.reset_cover')}</Button>
					{/if}
					<p class="text-xs text-muted-foreground">{coverBusy ? t('common.loading') : coverSaved ? t('plus_metadata.cover_saved') : t('plus_metadata.cover_hint')}</p>
				</div>
			</div>
			<label class="text-sm font-medium">
				{t('plus_metadata.title')}
				<input class="mt-1 w-full rounded-md border bg-background px-3 py-2" bind:value={title} required maxlength="500" />
			</label>
			<label class="text-sm font-medium">
				{t('plus_metadata.artist')}
				<input class="mt-1 w-full rounded-md border bg-background px-3 py-2"
					value={artists} maxlength="500"
					oninput={(e) => { artists = e.currentTarget.value; artistId = undefined; candidates = []; searched = false; }} />
			</label>
			<div class="flex items-center gap-2">
				<Button type="button" variant="outline" onclick={findArtist} disabled={!artists.trim() || searching}>
					{searching ? t('common.loading') : t('plus_metadata.find_artist')}
				</Button>
				<span class="text-xs text-muted-foreground">{artistId ? t('plus_metadata.linked') : t('plus_metadata.unlinked')}</span>
			</div>
			{#if candidates.length}
				<div class="max-h-44 overflow-y-auto rounded-md border p-1">
					{#each candidates as item (item.id)}
						<button type="button" class="flex w-full items-center gap-2 rounded-md p-2 text-left hover:bg-muted"
							onclick={() => selectArtist(item)}>
							{#if item.thumbnail}<img src={item.thumbnail} alt="" class="size-8 rounded-full object-cover" />{/if}
							<div class="min-w-0">
								<div class="truncate text-sm">{item.title}</div>
								<div class="truncate text-xs text-muted-foreground">{item.subtitle ?? item.id}</div>
							</div>
						</button>
					{/each}
				</div>
			{:else if searched}
				<span class="text-xs text-muted-foreground">{t('plus_metadata.no_matches')}</span>
			{/if}
			<div class="rounded-md bg-muted/40 p-2 text-xs text-muted-foreground">
				{t('plus_metadata.original')}: {song.title} · {song.artists}
				<Button type="button" variant="ghost" size="sm" onclick={() => {
					title = song.title;
					artists = song.artists;
					artistId = song.artist_runs?.length ? (song.artist_runs.length === 1 ? song.artist_runs[0].id : undefined) : song.artist_id;
					candidates = []; searched = false;
				}}>{t('plus_metadata.use_original')}</Button>
			</div>
			{#if error}<p role="alert" class="text-sm text-destructive">{error}</p>{/if}
			<Dialog.Footer>
				{#if trackOverride(song.video_id)}
					<Button type="button" variant="outline" onclick={() => save(true)}>{t('plus_metadata.reset')}</Button>
				{/if}
				<Button type="button" variant="ghost" onclick={close}>{t('common.cancel')}</Button>
				<Button type="submit" disabled={!title.trim()}>{t('common.save')}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
