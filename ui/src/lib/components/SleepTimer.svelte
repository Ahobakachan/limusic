<script lang="ts">
	import { onMount } from 'svelte';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import { Clock01Icon } from '@hugeicons/core-free-icons';
	import * as Popover from '$lib/components/ui/popover';
	import { Button } from '$lib/components/ui/button';
	import { sleepTimerRemaining, setSleepTimer } from '$lib/api';
	import { t } from '$lib/i18n.svelte';

	let remaining = $state(0);
	let minutes = $state<number | undefined>();
	let busy = $state(false);
	let error = $state('');
	const presets = [5, 10, 15, 30, 45, 60, 90];

	onMount(() => {
		let live = true;
		async function refresh() {
			if (busy) return;
			try { const value = await sleepTimerRemaining(); if (live && !busy) remaining = value; } catch {}
		}
		void refresh();
		const interval = setInterval(refresh, 1000);
		return () => { live = false; clearInterval(interval); };
	});
	async function set(value: number) {
		busy = true; error = '';
		try {
			await setSleepTimer(value);
			remaining = await sleepTimerRemaining();
		} catch (e) { error = String(e); }
		finally { busy = false; }
	}
	const status = $derived(remaining < 0 ? t('player.sleep_end') : remaining > 0
		? `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`
		: t('player.sleep_hint'));
</script>

<Popover.Root>
	<Popover.Trigger class="inline-flex size-8 cursor-pointer items-center justify-center rounded-md transition hover:bg-muted {remaining !== 0 ? 'text-primary' : 'text-muted-foreground'}" aria-label={t('player.sleep_timer')} title={t('player.sleep_timer')}>
		<HugeiconsIcon icon={Clock01Icon} class="size-5" />
	</Popover.Trigger>
	<Popover.Content side="top" align="end" sideOffset={10} class="w-72 max-w-[calc(100vw-2rem)] space-y-3">
		<div>
			<p class="text-sm font-semibold">{t('player.sleep_timer')}</p>
			<p class="text-xs text-muted-foreground" aria-live="polite">{status}</p>
		</div>
		<div class="grid grid-cols-3 gap-1">
			{#each presets as preset}
				<Button variant="outline" size="sm" disabled={busy} onclick={() => set(preset)}>{t('player.sleep_minutes', { minutes: preset })}</Button>
			{/each}
		</div>
		<Button class="w-full" variant="outline" disabled={busy} onclick={() => set(-1)}>{t('player.sleep_end')}</Button>
		<form class="flex gap-2" onsubmit={(e) => { e.preventDefault(); if (minutes && Number.isInteger(minutes) && minutes <= 1440) void set(minutes); }}>
			<input type="number" min="1" max="1440" bind:value={minutes} aria-label={t('player.sleep_custom')} placeholder={t('player.sleep_custom')} class="min-w-0 flex-1 rounded-md border bg-background px-2 text-sm" />
			<Button size="sm" type="submit" disabled={busy || !minutes || minutes < 1 || minutes > 1440 || !Number.isInteger(minutes)}>{t('player.sleep_start')}</Button>
		</form>
		{#if remaining !== 0}<Button variant="secondary" class="w-full" disabled={busy} onclick={() => set(0)}>{t('player.sleep_cancel')}</Button>{/if}
		{#if error}<p class="text-xs text-destructive">{error}</p>{/if}
	</Popover.Content>
</Popover.Root>
