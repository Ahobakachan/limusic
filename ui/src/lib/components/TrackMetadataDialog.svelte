<script lang="ts">
	import { untrack, onDestroy } from 'svelte';
	import { invoke } from '@tauri-apps/api/core';
	import { listen, type UnlistenFn } from '@tauri-apps/api/event';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { searchCards, search, type BrowseItem, type SongItem } from '$lib/api';
	import { t, currentLocale } from '$lib/i18n.svelte';
	import { useTrackArtwork, saveTrackArtwork, saveCatalogArtwork, removeTrackArtwork } from '$lib/track-artwork.svelte';
	import { collectCovers, type CoverCandidate } from '$lib/cover-search';
	import { thumb } from '$lib/thumb';
	import { matchingArtists, creditsFromDisplay, displayTrack } from '$lib/track-metadata';
	import { displayedSong, saveOverride, trackOverride, metadataEditor } from '$lib/track-metadata.svelte';

	let { song }: { song: SongItem } = $props();
	const initial = untrack(() => displayedSong(song));
	let title = $state(initial.title);
	let album = $state(initial.album ?? '');
	let year = $state(initial.year ?? '');
	let lyrics = $state(untrack(() => trackOverride(song.video_id)?.lyrics ?? ''));

	let nextCredit = 0;
	let credits = $state(creditsFromDisplay(initial).map(r => ({ ...r, key: ++nextCredit })));
	let searchKey = $state<number | null>(null);
	let generation = 0;
	let candidates = $state<BrowseItem[]>([]);
	let searching = $state(false);
	let error = $state('');
	let searched = $state(false);
	const artwork = useTrackArtwork(() => song.video_id);
	let coverBusy = $state(false);
	let coverSaved = $state(false);
	let covers = $state<CoverCandidate[]>([]);
	let coverSearch = $state(false);
	let coverSearched = $state(false);
	let pickedCover = $state<CoverCandidate | null>(null);
	let coverQuery = $state('');
	function defaultCoverQuery() { return [credits.map(c => c.text.trim()).filter(Boolean).join(' '), album.trim() || title.trim()].filter(Boolean).join(' '); }
	async function findCovers() {
		const q = coverQuery.trim() || defaultCoverQuery();
		if (!q || coverSearch || coverBusy) return;
		coverQuery = q; coverSearch = true; coverSearched = false; covers = []; pickedCover = null; error = '';
		try {
			const [albums, songs] = await Promise.allSettled([searchCards(q, 'albums'), search(q, false)]);
			if (albums.status === 'rejected' && songs.status === 'rejected') throw songs.reason;
			covers = collectCovers(albums.status === 'fulfilled' ? albums.value : [], songs.status === 'fulfilled' ? songs.value : []);
			coverSearched = true;
		} catch (e) { error = String(e); }
		finally { coverSearch = false; }
	}
	let googleToken: string | null = null;
	let stopGoogle: UnlistenFn | undefined;
	let disposed = false;
	let googlePreview = $state<{ file: File; url: string; width: number; height: number } | null>(null);
	function discardGoogle() {
		if (googlePreview) URL.revokeObjectURL(googlePreview.url);
		googlePreview = null;
	}
	function closeGoogle() {
		const token = googleToken;
		googleToken = null;
		stopGoogle?.(); stopGoogle = undefined;
		if (token) void invoke('close_google_cover_picker', { token }).catch(() => {});
	}
	onDestroy(() => { disposed = true; closeGoogle(); discardGoogle(); });
	async function googleCovers() {
		const q = coverQuery.trim() || defaultCoverQuery();
		if (!q || coverBusy) return;
		coverQuery = q; error = '';
		closeGoogle(); discardGoogle();
		const token = crypto.randomUUID();
		googleToken = token;
		try {
			const off = await listen<{ token: string; image: string }>('plus-google-cover-picked', async ({ payload }) => {
				if (disposed || googleToken !== token || payload.token !== token || coverBusy) return;
				closeGoogle(); coverBusy = true; error = '';
				try {
					const data = await invoke<{ mime: string; base64: string }>('download_google_cover', { image: payload.image });
					const bytes = Uint8Array.from(atob(data.base64), c => c.charCodeAt(0));
					const file = new File([bytes], 'google-cover', { type: data.mime });
					const bitmap = await createImageBitmap(file);
					try {
						if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 64_000_000) throw new Error('Unsupported image dimensions.');
						if (!disposed) googlePreview = { file, url: URL.createObjectURL(file), width: bitmap.width, height: bitmap.height };
					} finally { bitmap.close(); }
				} catch (e) { if (!disposed) error = String(e); }
				finally { coverBusy = false; }
			});
			if (disposed || googleToken !== token) { off(); return; }
			stopGoogle = off;
			await invoke('open_google_cover_picker', { query: q, token, russian: currentLocale.id === 'ru' });
			if (disposed || googleToken !== token) await invoke('close_google_cover_picker', { token });
		} catch(e) { if (googleToken === token) { closeGoogle(); error = String(e); } }
	}
	async function acceptGoogle() {
		if (!googlePreview || coverBusy) return;
		coverBusy = true; coverSaved = false; error = '';
		try {
			await saveTrackArtwork(song.video_id, googlePreview.file);
			coverSaved = true; discardGoogle(); covers = []; pickedCover = null; coverSearched = false;
		} catch(e) { error = String(e); }
		finally { coverBusy = false; }
	}
	function pasteCover(e: ClipboardEvent) {
		const file = Array.from(e.clipboardData?.files ?? []).find(f => ['image/png','image/jpeg','image/webp'].includes(f.type));
		if (file && !coverBusy) { e.preventDefault(); void changeCover(file); }
	}
	async function acceptCover() {
		if (!pickedCover || coverBusy) return;
		coverBusy = true; coverSaved = false; error = '';
		try {
			await saveCatalogArtwork(song.video_id, pickedCover.url);
			coverSaved = true; pickedCover = null; covers = []; coverSearched = false;
		} catch(e) { error = String(e); }
		finally { coverBusy = false; }
	}
	async function changeCover(file?: File) {
		coverBusy = true; coverSaved = false; error = '';
		try {
			if (file) await saveTrackArtwork(song.video_id, file);
			else await removeTrackArtwork(song.video_id);
			coverSaved = true;
		} catch (e) { error = String(e); }
		finally { coverBusy = false; }
	}

	function close() { if (!coverBusy) metadataEditor.song = null; }
	function clearSearch() {
		generation++; searchKey = null; searching = false; searched = false; candidates = [];
	}
	async function findArtist(key: number) {
		const q = credits.find(c => c.key === key)?.text.trim();
		if (!q) return;
		clearSearch();
		const g = generation;
		searchKey = key; searching = true; error = '';
		try {
			const results = await searchCards(q, 'artists');
			if (g === generation && credits.find(c => c.key === key)?.text.trim() === q) {
				candidates = matchingArtists(results).slice(0, 12); searched = true;
			}
		} catch (e) { if (g === generation) error = String(e); }
		finally { if (g === generation) searching = false; }
	}
	function selectArtist(item: BrowseItem) {
		const credit = credits.find(c => c.key === searchKey);
		if (credit) { credit.text = item.title; credit.id = item.id; }
		clearSearch();
	}
	function save(reset = false) {
		error = '';
		try {
			saveOverride(song.video_id, reset ? undefined : {
				title: title.trim(), album: album.trim(), year: year.trim(), lyrics: lyrics.trim() || undefined, artists: credits.map(c => c.text.trim()).filter(Boolean).join(' & '),
				artistCredits: credits.filter(c => c.text.trim()).map(c => ({ text: c.text.trim(), id: c.id }))
			});
			close();
		} catch (e) { error = String(e); }
	}
</script>

<Dialog.Root open onOpenChange={(open) => { if (!open) close(); }}>
	<Dialog.Content class="max-h-[90vh] overflow-y-auto sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>{t('plus_metadata.edit')}</Dialog.Title>
			<Dialog.Description>{t('plus_metadata.local_only')}</Dialog.Description>
		</Dialog.Header>
		<form class="flex flex-col gap-3" onpaste={pasteCover} onsubmit={(e) => { e.preventDefault(); if (title.trim() && !coverBusy) save(); }}>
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
			<div class="flex flex-wrap gap-2">
				<input class="min-w-0 flex-1 rounded border bg-background px-2 py-1 text-sm" bind:value={coverQuery}
					placeholder={defaultCoverQuery()} aria-label={t('plus_metadata.cover_query')} disabled={coverSearch || coverBusy} />
				<Button type="button" variant="outline" size="sm" disabled={coverSearch || coverBusy} onclick={findCovers}>
					{coverSearch ? t('common.loading') : t('plus_metadata.find_cover')}
				</Button>
			</div>
			<div class="flex flex-wrap items-center gap-2">
				<Button type="button" variant="outline" size="sm" disabled={coverBusy} onclick={googleCovers}>{t('plus_metadata.google_images')}</Button>
				<span class="text-xs text-muted-foreground">{t('plus_metadata.google_paste')}</span>
			</div>
			{#if googlePreview}
				<div class="flex items-center gap-3 rounded border p-2">
					<img src={googlePreview.url} alt="" class="size-24 rounded-md object-contain bg-muted" />
					<div class="flex min-w-0 flex-1 flex-col items-start gap-2">
						<span class="text-sm">{googlePreview.width} × {googlePreview.height}</span>
						<Button type="button" size="sm" disabled={coverBusy} onclick={acceptGoogle}>{t('plus_metadata.accept_cover')}</Button>
						<Button type="button" size="sm" variant="ghost" disabled={coverBusy} onclick={discardGoogle}>{t('plus_metadata.google_discard')}</Button>
					</div>
				</div>
			{/if}
			{#if covers.length}
				<div class="grid max-h-60 grid-cols-3 gap-2 overflow-y-auto rounded border p-2">
					{#each covers as cover (cover.url)}
						<button type="button" aria-pressed={pickedCover?.url === cover.url} disabled={coverBusy}
							class="min-w-0 rounded p-1 text-left hover:bg-muted {pickedCover?.url === cover.url ? 'ring-2 ring-primary' : ''}" onclick={() => pickedCover = cover}>
							<img src={thumb(cover.url, 200)} alt="" class="aspect-square w-full rounded object-cover"/>
							<span class="block truncate text-xs">{cover.title}</span>
							<span class="block truncate text-xs text-muted-foreground">{cover.subtitle}</span>
						</button>
					{/each}
				</div>
				<Button type="button" variant="outline" disabled={!pickedCover || coverBusy} onclick={acceptCover}>{t('plus_metadata.accept_cover')}</Button>
			{:else if coverSearched}<p class="text-xs text-muted-foreground">{t('common.no_matches')}</p>{/if}
			<label class="text-sm font-medium">
				{t('plus_metadata.title')}
				<input class="mt-1 w-full rounded-md border bg-background px-3 py-2" bind:value={title} required maxlength="500" />
			</label>
			<div class="grid grid-cols-[1fr_6rem] gap-2">
				<label class="text-sm font-medium">{t('plus_metadata.album')}
					<input class="mt-1 w-full rounded-md border bg-background px-3 py-2" bind:value={album} maxlength="500" />
				</label>
				<label class="text-sm font-medium">{t('plus_metadata.year')}
					<input class="mt-1 w-full rounded-md border bg-background px-3 py-2" bind:value={year} maxlength="4" pattern="[0-9]{4}" inputmode="numeric"/>
				</label>
			</div>
			<label class="text-sm font-medium">{t('plus_metadata.lyrics')}
				<textarea class="mt-1 min-h-28 w-full rounded-md border bg-background px-3 py-2" bind:value={lyrics} maxlength="50000"></textarea>
				<span class="text-xs font-normal text-muted-foreground">{t('plus_metadata.lyrics_hint')}</span>
			</label>
			<div class="flex flex-col gap-2">
				{#each credits as credit, i (credit.key)}
					<label class="text-sm font-medium">
						{t('plus_metadata.artist')} {i + 1}
						<input class="mt-1 w-full rounded-md border bg-background px-3 py-2" value={credit.text} maxlength="500"
							oninput={(e) => { credit.text = e.currentTarget.value; credit.id = undefined; clearSearch(); }} />
					</label>
					<div class="flex flex-wrap items-center gap-2">
						<Button type="button" variant="outline" size="sm" onclick={() => findArtist(credit.key)} disabled={!credit.text.trim() || (searching && searchKey === credit.key)}>
							{searching && searchKey === credit.key ? t('common.loading') : t('plus_metadata.find_artist')}
						</Button>
						{#if credits.length > 1}<Button type="button" size="sm" variant="ghost" onclick={() => { credits = credits.filter(c => c.key !== credit.key); clearSearch(); }}>{t('common.delete')}</Button>{/if}
						<span class="text-xs text-muted-foreground">{credit.id ? t('plus_metadata.linked') : t('plus_metadata.unlinked')}</span>
					</div>
					{#if searchKey === credit.key && candidates.length}
						<div class="max-h-44 overflow-y-auto rounded-md border p-1">
							{#each candidates as item (item.id)}
								<button type="button" class="flex w-full items-center gap-2 rounded-md p-2 text-left hover:bg-muted" onclick={() => selectArtist(item)}>
									{#if item.thumbnail}<img src={item.thumbnail} alt="" class="size-8 rounded-full object-cover" />{/if}
									<div class="min-w-0"><div class="truncate text-sm">{item.title}</div><div class="truncate text-xs text-muted-foreground">{item.subtitle ?? item.id}</div></div>
								</button>
							{/each}
						</div>
					{:else if searchKey === credit.key && searched}
						<span class="text-xs text-muted-foreground">{t('plus_metadata.no_matches')}</span>
					{/if}
				{/each}
				<Button type="button" variant="outline" size="sm" disabled={credits.length >= 30} onclick={() => { credits = [...credits, { key: ++nextCredit, text: '', id: undefined }]; clearSearch(); }}>{t('plus_metadata.add_artist')}</Button>
			</div>
			<div class="rounded-md bg-muted/40 p-2 text-xs text-muted-foreground">
				{t('plus_metadata.original')}: {song.title} · {song.artists}
				<Button type="button" variant="ghost" size="sm" onclick={() => {
					title = song.title; album = song.album ?? ""; year = song.year ?? ""; lyrics = "";
					credits = creditsFromDisplay(displayTrack(song, { title: song.title, artists: song.artists })).map(r => ({ ...r, key: ++nextCredit }));
					clearSearch();
				}}>{t('plus_metadata.use_original')}</Button>
			</div>
			{#if error}<p role="alert" class="text-sm text-destructive">{error}</p>{/if}
			<Dialog.Footer>
				{#if trackOverride(song.video_id)}
					<Button type="button" variant="outline" disabled={coverBusy} onclick={() => save(true)}>{t('plus_metadata.reset')}</Button>
				{/if}
				<Button type="button" variant="ghost" onclick={close}>{t('common.cancel')}</Button>
				<Button type="submit" disabled={!title.trim() || coverBusy}>{t('common.save')}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
