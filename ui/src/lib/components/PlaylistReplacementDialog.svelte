<script lang="ts">
	import { onMount } from 'svelte';
	import * as Dialog from '$lib/components/ui/dialog';
	import RepairPreview from '$lib/components/RepairPreview.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as api from '$lib/api';
	import type { SongItem } from '$lib/api';
	import { replacementCandidates } from '$lib/playlist-repair';
	import { displayedSong } from '$lib/track-metadata.svelte';
	import { thumb } from '$lib/thumb';
	import { t } from '$lib/i18n.svelte';
	import { auth } from '$lib/player.svelte';
	import RepairUploadPanel from '$lib/components/RepairUploadPanel.svelte';

	let { original, onClose, replace, busy }: {
		original: SongItem; onClose: () => void;
		replace: (candidate: SongItem) => Promise<void>; busy: boolean;
	} = $props();
	let displayOriginal = $derived(displayedSong(original));
	let showUpload = $state(false);
	let uploading = $state(false);
	let locked = $derived(busy || uploading);
	let query = $state('');
	let results = $state<SongItem[]>([]);
	let selected = $state<SongItem | null>(null);
	let loading = $state(false);
	let error = $state('');
	let generation = 0;
	let source = $state<'catalog'|'uploads'>('catalog');
	let uploadRows = $state<SongItem[]>([]);
	let continuation = $state<string | undefined>();
	let seenTokens = new Set<string>();

	onMount(() => {
		const display = displayedSong(original);
		query = [display.artists, display.title].filter(Boolean).join(' ');
		void search();
		return () => { generation++; };
	});
	async function loadUploads(more = false) {
		if (locked || loading || !auth.account?.signedIn) return;
		const g = ++generation, epoch = auth.epoch;
		source = 'uploads'; loading = true; error = ''; selected = null;
		if (!more) { uploadRows = []; results = []; continuation = undefined; seenTokens.clear(); }
		try {
			const token = more ? continuation : undefined;
			if (token && seenTokens.has(token)) throw new Error(t('plus_repair.uploads_repeat'));
			const page = token ? await api.getPlaylistMore(token) : await api.getPlaylist(api.LIBRARY_UPLOADS_ID);
			if (g !== generation || epoch !== auth.epoch) return;
			if (token) seenTokens.add(token);
			uploadRows = [...uploadRows, ...page.items.filter(s => s.is_upload)];
			continuation = page.continuation;
			const display = displayedSong(original);
			results = replacementCandidates({...original,title:display.title,artists:display.artists},uploadRows);
		} catch(e) { if (g === generation) error = String(e); }
		finally { if (g === generation) loading = false; }
	}
	async function search() {
		const q = query.trim();
		if (!q || locked) return;
		const g = ++generation;
		source = 'catalog'; error = ''; loading = true; selected = null; results = [];
		try {
			const [songs, videos] = await Promise.allSettled([api.search(q), api.searchVideos(q)]);
			if (g !== generation) return;
			if (songs.status === 'rejected' && videos.status === 'rejected') throw songs.reason;
			const display = displayedSong(original);
			results = replacementCandidates({ ...original, title:display.title, artists:display.artists },
				[...(songs.status === 'fulfilled' ? songs.value : []), ...(videos.status === 'fulfilled' ? videos.value : [])]).slice(0,40);
		} catch(e) { if (g === generation) error=String(e); }
		finally { if (g === generation) loading=false; }
	}
	async function confirm() {
		if (selected && !locked) {
			try { await replace(selected); }
			catch(e) { error=String(e); }
		}
	}
</script>
<Dialog.Root open onOpenChange={open => { if (!open && !locked) onClose(); }}>
	<Dialog.Content class="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
		<Dialog.Header>
			<Dialog.Title>{t('plus_repair.find')}</Dialog.Title>
			<Dialog.Description>{t('plus_repair.choose')} — {original.artists} — {original.title}</Dialog.Description>
		</Dialog.Header>
		<RepairPreview {original} candidate={selected} disabled={locked} />
		<form class="flex gap-2" onsubmit={e => { e.preventDefault(); void search(); }}>
			<input aria-label={t('plus_repair.find')} class="min-w-0 flex-1 rounded border bg-background px-3 py-2" bind:value={query} disabled={locked}/>
			<Button type="submit" disabled={locked || loading || !query.trim()}>{t('plus_repair.search')}</Button>
		</form>
		{#if auth.account?.signedIn}
			<div class="flex flex-wrap gap-2">
				<Button size="sm" variant="outline" disabled={locked || loading} onclick={() => loadUploads()}>{t('plus_repair.my_uploads')}</Button>
				<Button size="sm" variant="outline" disabled={locked} onclick={() => showUpload = !showUpload}>{t('plus_upload.title')}</Button>
				<Button size="sm" variant="ghost" disabled={locked} onclick={() => api.openExternal('https://music.youtube.com/').catch(e => error=String(e))}>{t('plus_repair.upload_web')}</Button>
			</div>
			{#if showUpload}<RepairUploadPanel initialTags={{title:displayOriginal.title,artist:displayOriginal.artists,album:displayOriginal.album ?? "",year:displayOriginal.year ?? ""}} bind:uploading onAccepted={() => { void loadUploads(); }}/>{/if}
			{#if source === 'uploads'}<p class="text-xs text-muted-foreground">{t('plus_repair.upload_web_hint')}</p>{/if}
		{/if}
		{#if loading}<p role="status">{t('common.loading')}</p>{/if}
		{#if error}<p role="alert" class="text-sm text-destructive">{error}</p>{/if}
		{#if !loading && !results.length && !error}<p class="text-sm text-muted-foreground">{t('plus_repair.no_results')}</p>{/if}
		<div class="max-h-[48vh] space-y-1 overflow-y-auto">
			{#each results as candidate (candidate.video_id)}
				<button class="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-accent/20 {selected?.video_id === candidate.video_id ? 'bg-primary/15 ring-1 ring-primary' : ''}"
					aria-pressed={selected?.video_id === candidate.video_id} disabled={locked} onclick={() => selected=candidate}>
					{#if candidate.thumbnail}<img src={thumb(candidate.thumbnail,96)} alt="" class="size-10 rounded object-cover"/>{/if}
					<div class="min-w-0 flex-1"><div class="truncate">{candidate.title}</div><div class="truncate text-sm text-muted-foreground">{candidate.artists}</div></div>
					<span class="text-xs text-muted-foreground">{candidate.duration ?? ''}</span>
				</button>
			{/each}
		</div>
		{#if source === 'uploads' && continuation}
			<Button variant="outline" size="sm" disabled={loading || locked} onclick={() => loadUploads(true)}>{t('plus_repair.uploads_more')}</Button>
		{/if}
		<p class="text-xs text-muted-foreground">{t('plus_repair.safe_replace')}</p>
		<Dialog.Footer>
			<Button variant="outline" onclick={onClose} disabled={locked}>{t('common.close')}</Button>
			<Button onclick={confirm} disabled={!selected || locked}>{busy ? t('selection.move_saving') : t('plus_repair.replace')}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
