<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import RepairPreview from '$lib/components/RepairPreview.svelte';
	import * as api from '$lib/api';
	import { auth, toast } from '$lib/player.svelte';
	import { t } from '$lib/i18n.svelte';
	import { importError } from '$lib/import.svelte';
	import { parseYtLink } from '$lib/ytlink';
	import RepairUploadPanel from '$lib/components/RepairUploadPanel.svelte';
	import { displayedSong } from '$lib/track-metadata.svelte';
	let { playlistId, onClose }: {playlistId:string; onClose:(changed:boolean)=>void} = $props();
	const epoch = untrack(() => auth.epoch);
	let rows = $state<api.ImportGap[] | null>(null);
	let loaded = $state(false);
	let active = $state<api.ImportGap | null>(null);
	let query = $state('');
	let results = $state<api.SongItem[]>([]);
	let candidate = $state<api.SongItem | null>(null);
	let loading = $state(false);
	let saving = $state(false);
	let uploading = $state(false);
	let showUpload = $state(false);
	let locked = $derived(saving || uploading);
	let error = $state('');
	let changed = false;
	let generation = 0;
	let uploadToken = $state<string | undefined>();
	let uploadMode = $state(false);
	const seenTokens = new Set<string>();
	const current = () => auth.epoch === epoch;
	const duration = (ms?: number|null) => ms ? `${Math.floor(ms/60000)}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}` : '';
	function dedup(items: api.SongItem[]) {
		const seen = new Set<string>();
		return items.filter(s=>!!s.video_id && !s.unavailable && !seen.has(s.video_id) && !!seen.add(s.video_id));
	}
	function select(row: api.ImportGap) {
		generation++; loading=false; showUpload=false; active=row; candidate=null; error=''; uploadMode=false; uploadToken=undefined;
		query=[row.artists,row.title].filter(Boolean).join(' ');
		results=dedup([...(row.pick?[row.pick]:[]),...row.candidates]);
	}
	async function reload() {
		loaded=false; error='';
		try {
			const report=await api.importGaps(playlistId);
			if (!current()) return;
			rows=report; loaded=true;
			if (report?.length) select(report[0]); else active=null;
		} catch(e) { error=importError(e); }
	}
	onMount(()=>{void reload(); return ()=>{generation++;};});
	async function search() {
		if (!query.trim() || locked || !current()) return;
		const g=++generation; error=''; loading=true; candidate=null; uploadMode=false; uploadToken=undefined;
		try {
			const url=parseYtLink(query.trim());
			const found=url?.kind==='song'?[await api.song(url.id)]:await api.repairSearch(query.trim());
			if(g===generation && current())results=dedup(found);
		} catch(e){if(g===generation)error=importError(e);}
		finally{if(g===generation)loading=false;}
	}
	async function uploads(more=false) {
		if(locked || loading || !current()) return;
		const g=++generation; loading=true; error=''; candidate=null; uploadMode=true;
		if(!more){results=[]; uploadToken=undefined;seenTokens.clear();}
		try {
			const token=more?uploadToken:undefined;
			if(token && seenTokens.has(token))throw Error(t('plus_repair.uploads_repeat'));
			const page=token?await api.getPlaylistMore(token):await api.getPlaylist(api.LIBRARY_UPLOADS_ID);
			if(g!==generation || !current())return;
			if(token)seenTokens.add(token);
			results=dedup([...results,...page.items.filter(s=>s.is_upload)]);
			uploadToken=page.continuation;
		} catch(e){if(g===generation)error=String(e);}
		finally{if(g===generation)loading=false;}
	}
	async function resolve() {
		if(!active || !candidate || locked || !current())return;
		const key=active.key, choice=candidate;
		saving=true;error='';
		try{
			await api.importResolveGap(playlistId,key,choice);
			changed=true;
			if(!current())return;
			rows=(rows??[]).filter(r=>r.key!==key);
			toast.success(t('import.gap_resolved'));
			if(rows.length)select(rows[0]);else active=null;
		}catch(e){error=importError(e);}
		finally{saving=false;}
	}
	function close(){if(!locked){generation++;onClose(changed);}}
</script>

<Dialog.Root open onOpenChange={open=>{if(!open)close();}}>
	<Dialog.Content class="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
		<Dialog.Header>
			<Dialog.Title>{t('import.gaps_title')} {rows? '· '+rows.length:''}</Dialog.Title>
			<Dialog.Description>{t('import.gaps_hint')}</Dialog.Description>
		</Dialog.Header>
		{#if !current()}<p role="alert" class="text-destructive">{t('selection.account_changed')}</p>
		{:else if !loaded && !error}<p>{t('common.loading')}</p>
		{:else if loaded && rows===null}<p>{t('import.gaps_no_report')}</p>
		{:else if loaded && !rows?.length}<p>{t('import.gaps_empty')}</p>
		{:else if rows?.length && active}
			<div class="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
				<div class="max-h-[55vh] overflow-y-auto rounded-md border p-1">
					{#each rows as row (row.key)}
						<button class="block w-full rounded-md p-2 text-left {row.key===active.key?'bg-primary/15':'hover:bg-muted'}" disabled={locked} onclick={()=>select(row)}>
							<div class="truncate text-sm font-medium">{row.title}</div>
							<div class="truncate text-xs text-muted-foreground">{[row.artists,row.album,duration(row.durationMs)].filter(Boolean).join(' · ')}</div>
						</button>
					{/each}
				</div>
				<div class="min-w-0 space-y-3">
					{#key active.key}<RepairPreview {candidate} disabled={locked || !current()}/>{/key}
					<form class="flex gap-2" onsubmit={e=>{e.preventDefault();void search();}}>
						<input class="min-w-0 flex-1 rounded border bg-background px-2 py-2 text-sm" bind:value={query} aria-label={t('import.search_ytm')} disabled={locked}/>
						<Button type="submit" disabled={locked || loading || !query.trim()}>{t('plus_repair.search')}</Button>
					</form>
					{#if auth.account?.signedIn}
						<div class="flex gap-2 flex-wrap">
							<Button size="sm" variant="outline" disabled={locked || loading} onclick={()=>uploads()}>{t('plus_repair.my_uploads')}</Button>
							<Button size="sm" variant="outline" disabled={locked} onclick={()=>showUpload = !showUpload}>{t('plus_upload.title')}</Button>
						</div>
					{#if showUpload}<RepairUploadPanel initialTags={{title:active.title,artist:active.artists,album:active.album ?? "",year:""}} bind:uploading onAccepted={() => { void uploads(); }}/>{/if}
					{/if}
					{#if loading}<p class="text-sm">{t('common.loading')}</p>{/if}
					<div class="max-h-[30vh] overflow-y-auto rounded-md border p-1">
						{#each results as song (song.video_id)}
							{@const display=displayedSong(song)}
							<button class="block w-full rounded-md p-2 text-left {candidate?.video_id===song.video_id?'bg-primary/15':'hover:bg-muted'}" disabled={locked} onclick={()=>candidate=song}>
								<div class="truncate text-sm font-medium">{display.title}</div>
								<div class="truncate text-xs text-muted-foreground">{[display.artists,display.album,song.duration].filter(Boolean).join(' · ')}</div>
							</button>
						{:else}<p class="p-2 text-sm text-muted-foreground">{t('import.no_candidates')}</p>{/each}
						{#if uploadMode && uploadToken}<Button size="sm" variant="ghost" disabled={locked || loading} onclick={()=>uploads(true)}>{t('plus_repair.uploads_more')}</Button>{/if}
					</div>
					<Button onclick={resolve} disabled={locked || loading || !candidate || !current()}>{saving?t('common.loading'):t('import.gap_add')}</Button>
				</div>
			</div>
		{/if}
		{#if error}<p role="alert" class="text-sm text-destructive">{error}</p>{/if}
		<Dialog.Footer>
			<Button variant="outline" disabled={locked} onclick={close}>{t('common.close')}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
