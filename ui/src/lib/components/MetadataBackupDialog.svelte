<script lang="ts">
	import * as Dialog from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { ui } from '$lib/player.svelte';
	import { t } from '$lib/i18n.svelte';
	import { exportMetadataBackup, readMetadataBackup, restoreMetadataBackup } from '$lib/metadata-backup.svelte';
	import type { MergePolicy } from '$lib/metadata-backup';
	let preview = $state.raw<Awaited<ReturnType<typeof readMetadataBackup>> | null>(null);
	let fileName = $state('');
	let policy = $state<MergePolicy>('keep');
	let busy = $state(false);
	let error = $state('');
	let message = $state('');
	let picker: HTMLInputElement;
	function close() { if (!busy) ui.metadataBackupOpen = false; }
	async function save() {
		if (busy) return;
		busy = true; error = ''; message = '';
		try { if (await exportMetadataBackup()) message = t('plus_backup.exported'); }
		catch (e) { error = String(e); }
		finally { busy = false; }
	}
	async function read(file: File) {
		if (busy) return;
		busy = true; error = ''; message = ''; preview = null; policy = 'keep'; fileName = '';
		try { preview = await readMetadataBackup(file); fileName = file.name; }
		catch (e) { error = String(e); }
		finally { busy = false; }
	}
	async function restore() {
		if (busy || !preview) return;
		busy = true; error = ''; message = '';
		try {
			const result = await restoreMetadataBackup(preview, policy);
			message = t('plus_backup.restored', { metadata: result.metadata, artwork: result.artwork });
			if (!result.matcherSynced) message += ' ' + t('plus_backup.matcher_pending');
			preview = null;
		} catch (e) { error = String(e); }
		finally { busy = false; }
	}
</script>

<Dialog.Root open onOpenChange={open => { if (!open) close(); }}>
	<Dialog.Content stacked class="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>{t('plus_backup.title')}</Dialog.Title>
			<Dialog.Description>{t('plus_backup.private_hint')}</Dialog.Description>
		</Dialog.Header>
		<div class="flex flex-wrap gap-2">
			<Button variant="outline" disabled={busy} onclick={save}>{t('plus_backup.export')}</Button>
			<Button variant="outline" disabled={busy} onclick={() => picker.click()}>{t('plus_backup.choose')}</Button>
			<input type="file" accept=".json,application/json" bind:this={picker} class="hidden"
				onchange={e => {
					const file = e.currentTarget.files?.[0];
					e.currentTarget.value = '';
					if (file) void read(file);
				}} />
		</div>
		{#if preview}
			<div class="space-y-3 rounded-lg border p-3">
				<div class="min-w-0">
					<p class="break-all text-sm font-medium">{fileName}</p>
					<p class="text-xs text-muted-foreground">{new Date(preview.backup.exportedAt).toLocaleString()}</p>
					<p class="mt-1 text-sm">{t('plus_backup.contents', { metadata: preview.backup.metadata.length, artwork: preview.backup.artwork.length })}</p>
				</div>
				<label class="block text-sm">
					{t('plus_backup.policy')}
					<select class="mt-1 block w-full rounded-md border bg-background p-2" bind:value={policy} disabled={busy}>
						<option value="keep">{t('plus_backup.keep')}</option>
						<option value="replace">{t('plus_backup.replace')}</option>
					</select>
				</label>
				<p class="text-xs text-muted-foreground">{policy === 'replace' ? t('plus_backup.replace_hint') : t('plus_backup.keep_hint')}</p>
				<Button disabled={busy || (!preview.backup.metadata.length && !preview.backup.artwork.length)} onclick={restore}>{t('plus_backup.restore')}</Button>
			</div>
		{/if}
		{#if busy}<p role="status" class="text-sm text-muted-foreground">{t('common.loading')}</p>{/if}
		{#if error}<p role="alert" class="break-words text-sm text-destructive">{error}</p>{/if}
		{#if message}<p role="status" class="text-sm">{message}</p>{/if}
		<Dialog.Footer><Button variant="outline" disabled={busy} onclick={close}>{t('common.close')}</Button></Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
