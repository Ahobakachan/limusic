<script lang="ts">
	import * as Dialog from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { musicUpload, openMusicUpload, sendMusicUploads } from '$lib/music-upload.svelte';
	import { auth } from '$lib/player.svelte';
	import { t } from '$lib/i18n.svelte';
	let pending = $derived(musicUpload.rows.some(row => row.status === 'pending'));
	let accountChanged = $derived(musicUpload.accountEpoch !== auth.epoch);
	function close() { if (!musicUpload.busy) musicUpload.open = false; }
</script>

<Dialog.Root open={musicUpload.open} onOpenChange={open => { if (!open) close(); }}>
	<Dialog.Content class="max-h-[90vh] overflow-y-auto sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>{t('plus_upload.title')}</Dialog.Title>
			<Dialog.Description>{t('plus_upload.description')} {musicUpload.accountName}</Dialog.Description>
		</Dialog.Header>
		<label class="block cursor-pointer rounded-lg border-2 border-dashed p-6 text-center hover:bg-muted/40">
			<span class="text-sm font-medium">{t('plus_upload.drop')}</span>
			<input type="file" multiple accept=".mp3,.flac,.m4a,.ogg,.wma" class="mt-3 block w-full text-xs"
				disabled={musicUpload.busy || accountChanged} onchange={e => {openMusicUpload(Array.from(e.currentTarget.files ?? []));e.currentTarget.value='';}} />
			<span class="mt-2 block text-xs text-muted-foreground">MP3, FLAC, M4A, OGG, WMA · 300 MB</span>
		</label>
		<div class="max-h-64 space-y-2 overflow-y-auto">
			{#each musicUpload.rows as row, i (row.file)}
				<div class="flex items-center justify-between gap-2 rounded-md border p-2 text-sm">
					<div class="min-w-0 flex-1">
						<p class="truncate">{row.file.name}</p>
						<p class="text-xs text-muted-foreground">{(row.file.size / 1024 / 1024).toFixed(1)} MB · {t(`plus_upload.${row.status}`)}</p>
						{#if row.error}<p role="alert" class="break-words text-xs text-destructive">{row.error}</p>{/if}
					</div>
					{#if row.status !== 'accepted' && !musicUpload.busy}
						<Button variant="ghost" size="sm" onclick={() => musicUpload.rows.splice(i,1)}>{t('common.delete')}</Button>
					{/if}
				</div>
			{/each}
		</div>
		{#if accountChanged}<p role="alert" class="text-sm text-destructive">{t('plus_upload.account_changed')}</p>{/if}
		<p class="text-xs text-muted-foreground">{t('plus_upload.processing')}</p>
		<Dialog.Footer>
			<Button variant="outline" onclick={close} disabled={musicUpload.busy}>{t('common.close')}</Button>
			<Button onclick={sendMusicUploads} disabled={!pending || musicUpload.busy || accountChanged}>{t('plus_upload.send')}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
