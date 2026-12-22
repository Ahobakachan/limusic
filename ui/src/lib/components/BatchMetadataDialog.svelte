<script lang="ts">
	import { untrack } from 'svelte';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { searchCards, type BrowseItem, type SongItem } from '$lib/api';
	import { t } from '$lib/i18n.svelte';
	import { auth, toast } from '$lib/player.svelte';
	import { displayedSong, metadataEditor, saveOverrides, trackOverride } from '$lib/track-metadata.svelte';
	import { matchingArtists } from '$lib/track-metadata';
	import { batchMetadataChanges, uniqueMetadataSongs, type BatchMetadataPatch } from '$lib/batch-metadata';

	let { songs }: {songs: SongItem[]} = $props();
	const epoch = untrack(() => auth.epoch);
	const distinct = $derived(uniqueMetadataSongs(songs));
	let editTitle = $state(false);
	let editArtist = $state(false);
	let editAlbum = $state(false);
	let editYear = $state(false);
	let find = $state('');
	let replace = $state('');
	let album = $state('');
	let year = $state('');
	let nextKey = 1;
	let credits = $state<{key:number; text:string; id?:string}[]>([{key:1,text:''}]);
	let searching = $state(false);
	let searchKey = $state<number | null>(null);
	let results = $state<BrowseItem[]>([]);
	let searched = $state(false);
	let error = $state('');
	let generation = 0;
	function resetSearch() { generation++; searching = false; searched = false; searchKey = null; results = []; }
	async function searchArtist(key: number) {
		const query = credits.find(c => c.key === key)?.text.trim();
		if (!query) return;
		resetSearch();
		const g = generation; searchKey = key; searching = true; error = '';
		try {
			const found = await searchCards(query, 'artists');
			if (generation === g && epoch === auth.epoch) { results = matchingArtists(found).slice(0,12); searched = true; }
		} catch(e) { if (generation === g) error = String(e); }
		finally { if (generation === g) searching = false; }
	}
	function choose(item: BrowseItem) {
		const credit = credits.find(c => c.key === searchKey);
		if (credit) { credit.text = item.title; credit.id = item.id; }
		resetSearch();
	}
	const patch = $derived<BatchMetadataPatch>({
		...(editTitle ? { title:{find,replace} } : {}),
		...(editArtist ? { artists:credits.map(c => ({text:c.text.trim(),id:c.id})) } : {}),
		...(editAlbum ? { album:album.trim() } : {}),
		...(editYear ? { year:year.trim() } : {})
	});
	const valid = $derived((editTitle || editArtist || editAlbum || editYear) &&
		(!editTitle || !!find.trim()) && (!editArtist || credits.every(c => !!c.text.trim())) &&
		(!editYear || /^(?:[0-9]{4})?$/.test(year)));
	const preview = $derived.by(() => {
		if (!valid) return {changes:[],error:''};
		try { return {changes:batchMetadataChanges(distinct, trackOverride, patch),error:''}; }
		catch(e) { return {changes:[],error:String(e)}; }
	});
	function close() { resetSearch(); metadataEditor.batch = null; }
	function save() {
		if (auth.epoch !== epoch || !valid || !preview.changes.length) return;
		error = '';
		try {
			saveOverrides(preview.changes.map(({song,value}) => [song.video_id,value]));
			toast.success(t('plus_metadata.batch_saved', {count:preview.changes.length}));
			close();
		} catch(e) { error = String(e); }
	}
</script>

<Dialog.Root open onOpenChange={open => {if (!open) close();}}>
	<Dialog.Content class="max-h-[90vh] overflow-y-auto sm:max-w-xl">
		<Dialog.Header>
			<Dialog.Title>{t('plus_metadata.batch_edit')} · {distinct.length}</Dialog.Title>
			<Dialog.Description>{t('plus_metadata.batch_hint')}</Dialog.Description>
		</Dialog.Header>
		<form class="flex flex-col gap-3" onsubmit={e => {e.preventDefault(); save();}}>
			<label class="flex gap-2 items-center text-sm font-medium"><input type="checkbox" bind:checked={editTitle} />{t('plus_metadata.batch_title')}</label>
			{#if editTitle}
				<div class="grid grid-cols-2 gap-2 pl-6">
					<label class="text-xs">{t('plus_metadata.batch_find')}
						<input class="mt-1 w-full rounded-md border bg-background px-2 py-2 text-sm" bind:value={find} maxlength="500" required />
					</label>
					<label class="text-xs">{t('plus_metadata.batch_replace')}
						<input class="mt-1 w-full rounded-md border bg-background px-2 py-2 text-sm" bind:value={replace} maxlength="500" />
					</label>
				</div>
			{/if}
			<label class="flex gap-2 items-center text-sm font-medium"><input type="checkbox" bind:checked={editArtist}/>{t('plus_metadata.artist')}</label>
			{#if editArtist}
				<div class="flex flex-col gap-2 pl-6">
					{#each credits as credit,i (credit.key)}
						<label class="text-xs">{t('plus_metadata.artist')} {i+1}
							<input class="mt-1 w-full rounded-md border bg-background px-2 py-2 text-sm" maxlength="500" required value={credit.text}
								oninput={e => {credit.text = e.currentTarget.value; credit.id = undefined; resetSearch();}}/>
						</label>
						<div class="flex items-center flex-wrap gap-2">
							<Button type="button" size="sm" variant="outline" onclick={() => searchArtist(credit.key)} disabled={!credit.text.trim() || searching}>{t('plus_metadata.find_artist')}</Button>
							{#if credits.length > 1}<Button type="button" size="sm" variant="ghost" onclick={() => {credits=credits.filter(c=>c.key!==credit.key); resetSearch();}}>{t('common.delete')}</Button>{/if}
							<span class="text-xs text-muted-foreground">{credit.id ? t('plus_metadata.linked') : t('plus_metadata.unlinked')}</span>
						</div>
						{#if searchKey === credit.key}
							{#if searching}<p class="text-xs text-muted-foreground">{t('common.loading')}</p>
							{:else if results.length}
								<div class="max-h-36 overflow-y-auto rounded-md border">
									{#each results as item (item.id)}
										<button type="button" onclick={() => choose(item)} class="flex w-full items-center gap-2 p-2 text-left text-sm hover:bg-muted">
											{#if item.thumbnail}<img src={item.thumbnail} alt="" class="size-8 rounded-full object-cover" />{/if}
											{item.title}
										</button>
									{/each}
								</div>
							{:else if searched}<p class="text-xs text-muted-foreground">{t('plus_metadata.no_matches')}</p>{/if}
						{/if}
					{/each}
					<Button type="button" variant="outline" size="sm" disabled={credits.length>=30} onclick={() => credits=[...credits,{key:++nextKey,text:''}]}>{t('plus_metadata.add_artist')}</Button>
				</div>
			{/if}
			<label class="flex gap-2 items-center text-sm font-medium"><input type="checkbox" bind:checked={editAlbum}/>{t('plus_metadata.album')}</label>
			{#if editAlbum}<input aria-label={t('plus_metadata.album')} class="ml-6 rounded-md border bg-background px-2 py-2 text-sm" bind:value={album} maxlength="500" placeholder={t('plus_metadata.batch_clear')}/>{/if}
			<label class="flex gap-2 items-center text-sm font-medium"><input type="checkbox" bind:checked={editYear}/>{t('plus_metadata.year')}</label>
			{#if editYear}<input aria-label={t('plus_metadata.year')} class="ml-6 rounded-md border bg-background px-2 py-2 text-sm" bind:value={year} maxlength="4" pattern="[0-9]{4}" inputmode="numeric" placeholder={t('plus_metadata.batch_clear')}/>{/if}
			{#if preview.changes.length}
				<div class="rounded-md border p-2">
					<p class="text-xs font-medium mb-2">{t('plus_metadata.batch_count',{count:preview.changes.length})}</p>
					{#each preview.changes.slice(0,4) as {song,value} (song.video_id)}
						<div class="py-1 border-b last:border-b-0">
							<div class="truncate text-xs text-muted-foreground">{displayedSong(song).title} — {displayedSong(song).artists}</div>
							<div class="truncate text-sm">{value.title} — {value.artists}</div>
							{#if editAlbum || editYear}<div class="truncate text-xs text-muted-foreground">{[value.album ?? displayedSong(song).album,value.year ?? displayedSong(song).year].filter(Boolean).join(' · ')}</div>{/if}
						</div>
					{/each}
				</div>
			{:else if valid && !preview.error}
				<p class="text-sm text-muted-foreground">{t('plus_metadata.batch_no_changes')}</p>
			{/if}
			{#if error || preview.error}<p role="alert" class="text-sm text-destructive">{error || preview.error}</p>{/if}
			{#if auth.epoch!==epoch}<p role="alert" class="text-sm text-destructive">{t('plus_metadata.batch_account')}</p>{/if}
			<Dialog.Footer>
				<Button type="button" variant="ghost" onclick={close}>{t('common.cancel')}</Button>
				<Button type="submit" disabled={!valid || !preview.changes.length || auth.epoch!==epoch}>{t('plus_metadata.batch_apply',{count:preview.changes.length})}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
