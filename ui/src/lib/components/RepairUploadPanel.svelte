<script lang="ts">
	import { untrack } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import { auth } from '$lib/player.svelte';
	import { t } from '$lib/i18n.svelte';
	import { uploadFileError } from '$lib/music-upload';
	import { uploadMusicBytes, uploadMusicUrl, type RepairTags } from '$lib/api';
	import { musicUpload } from '$lib/music-upload.svelte';
	import { invalidateCachedPrefix } from '$lib/pagecache';

	let { uploading = $bindable(false), onAccepted, initialTags }: { uploading?: boolean; onAccepted: () => void; initialTags: RepairTags } = $props();
	const epoch = untrack(() => auth.epoch);
	let file = $state<File | null>(null);
	let remote = $state(false);
	let url = $state('');
	let authorized = $state(false);
	let tags = $state(untrack(() => ({ ...initialTags })));
	let ready = $derived(remote ? !!url.trim() && authorized && !!tags.title.trim() && !!tags.artist.trim() : !!file);
	let error = $state('');
	let accepted = $state(false);
	let current = $derived(auth.epoch === epoch && !!auth.account?.signedIn);
	async function send() {
		if (!ready || uploading || !current) return;
		const issue = !remote && file ? uploadFileError(file) : undefined;
		if (issue) { error = t(`plus_upload.${issue}`); return; }
		uploading = true; error = ''; accepted = false;
		try {
			if (remote) {
				await uploadMusicUrl(url.trim(), { ...tags }, authorized);
				url = ''; authorized = false;
			} else if (file) {
				const bytes = new Uint8Array(await file.arrayBuffer());
				if (auth.epoch !== epoch || !auth.account?.signedIn) throw new Error(t('plus_upload.account_changed'));
				await uploadMusicBytes(file.name, bytes);
			} else return;
			musicUpload.revision++;
			invalidateCachedPrefix('library:uploads');
			accepted = true; file = null;
		} catch(e) { error = String(e); file = null; authorized = false; }
		finally { uploading = false; }
		if (accepted && auth.epoch === epoch) onAccepted();
	}
</script>

<div class="space-y-2 rounded-md border p-3">
	<div class="flex flex-wrap gap-2">
		<Button size="sm" variant={!remote ? 'default' : 'outline'} disabled={uploading} onclick={() => { remote = false; error = ''; accepted = false; }}>{t('plus_upload.local_file')}</Button>
		<Button size="sm" variant={remote ? 'default' : 'outline'} disabled={uploading} onclick={() => { remote = true; error = ''; accepted = false; }}>{t('plus_upload.external_url')}</Button>
	</div>
	{#if remote}
		<label class="block text-sm">{t('plus_upload.external_url')}
			<input type="url" placeholder="https://example.org/song.flac" bind:value={url} maxlength="4096" disabled={uploading || !current} class="mt-1 w-full rounded border bg-background px-2 py-1"/>
		</label>
		{#each ['title', 'artist', 'album', 'year'] as field}
			{@const key = field as keyof RepairTags}
			<label class="block text-sm">{t(`plus_metadata.${key}`)}
				<input bind:value={tags[key]} maxlength={field === 'year' ? 4 : 500} disabled={uploading || !current} class="mt-1 w-full rounded border bg-background px-2 py-1"/>
			</label>
		{/each}
		<label class="flex items-start gap-2 text-xs"><input type="checkbox" bind:checked={authorized} disabled={uploading || !current}/>{t('plus_upload.authorized')}</label>
		<p class="text-xs text-muted-foreground">{t('plus_upload.external_hint')}</p>
	{:else}
	<label class="block text-sm">
		{t('plus_upload.drop')}
		<input type="file" accept=".mp3,.flac,.m4a,.ogg,.wma" class="mt-2 block w-full text-xs"
			disabled={uploading || !current} onchange={e => { file = e.currentTarget.files?.[0] ?? null; e.currentTarget.value = ''; error = ''; accepted = false; }}/>
	</label>
	{#if file}<p class="break-words text-xs">{file.name}</p>{/if}
	{/if}
	<p class="text-xs text-muted-foreground">{t('plus_upload.processing')}</p>
	{#if accepted}<p role="status" class="text-sm">{t('plus_upload.accepted')}</p>{/if}
	{#if !current}<p role="alert" class="text-xs text-destructive">{t('plus_upload.account_changed')}</p>{/if}
	{#if error}<p role="alert" class="break-words text-xs text-destructive">{error}</p>{/if}
	<Button size="sm" disabled={!ready || uploading || !current} onclick={send}>{uploading ? t('plus_upload.sending') : t('plus_upload.send')}</Button>
</div>
