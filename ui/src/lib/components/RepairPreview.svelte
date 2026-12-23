<script lang="ts">
	import { onMount } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import * as api from '$lib/api';
	import type { SongItem } from '$lib/api';
	import { playback } from '$lib/player.svelte';
	import { link } from '$lib/link.svelte';
	import { durationSecs } from '$lib/nowlyrics.svelte';
	import { t } from '$lib/i18n.svelte';

	let { original, candidate, disabled = false }: { original?: SongItem | null; candidate: SongItem | null; disabled?: boolean } = $props();
	let active = $state<SongItem | null>(null);
	let loading = $state(false);
	let paused = $state(false);
	let position = $state(0);
	let duration = $state(0);
	let error = $state('');
	let heard = false;
	let startedAt = 0;
	let generation = 0;
	let alive = true;
	let pausedMain: string | null = null;
	let transition: Promise<void> = Promise.resolve();
	let polling = false;
	function time(n: number) {
		const s = Math.max(0, Math.floor(n));
		return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + String(Math.floor(s / 60) % (s >= 3600 ? 60 : Infinity)).padStart(s >= 3600 ? 2 : 1, '0') + ':' + String(s % 60).padStart(2, '0');
	}
	async function restoreMain() {
		const id = pausedMain;
		pausedMain = null;
		if (!id || link.remote) return;
		const main = await api.getPlayback().catch(() => null);
		if (main?.now?.videoId === id && main.paused) await api.togglePause().catch(() => {});
	}
	async function stop() {
		generation++;
		active = null; loading = false; heard = false;
		await api.previewStop().catch(() => {});
		await transition.catch(() => {});
		if (!active) await restoreMain();
	}
	async function start(song: SongItem) {
		if (disabled || loading || !song.video_id) return;
		const g = ++generation;
		active = song; position = 0; duration = durationSecs(song.duration) ?? 0;
		paused = false; loading = true; error = ''; heard = false;
		transition = (async () => {
			await api.previewStop();
			if (!alive || g !== generation) return;
			if (!link.remote && !pausedMain && playback.now && !playback.paused) {
				const id = playback.now.videoId;
				await api.togglePause();
				pausedMain = id;
			}
			if (!alive || g !== generation) return;
			// The separate audio engine neither touches the queue nor records a listen.
			await api.previewPlay(song.video_id, !!song.is_upload, duration, 0);
			startedAt = performance.now();
		})();
		try { await transition; }
		catch (e) {
			if (g === generation) {
				error = String(e);
				active = null;
				await restoreMain();
			}
		} finally { if (g === generation) loading = false; }
	}
	async function poll() {
		if (!active || loading || polling) return;
		polling = true;
		const g = generation;
		try {
			const state = await api.previewState();
			if (!alive || g !== generation || !state) return;
			if (state.position !== null && Number.isFinite(state.position)) {
				position = Math.max(0,state.position); heard = true;
			}
			if (state.duration && state.duration > 0) duration = state.duration;
			paused = state.paused;
			if (heard && state.idle) await stop();
			else if (!heard && performance.now() - startedAt > 15000 && state.idle) {
				error = t('plus_repair.preview_failed'); await stop();
			}
			// An unrelated main playback wins rather than mixing two tracks.
			else if (!link.remote && playback.now && !playback.paused && performance.now() - startedAt > 1000) await stop();
		} catch(e) { if (alive && g === generation) error = String(e); }
		finally { polling = false; }
	}
	async function toggle() {
		try { await api.previewPause(!paused); paused = !paused; }
		catch(e) { error = String(e); }
	}
	async function seek(value: number) {
		try { await api.previewSeek(value); position = value; }
		catch(e) { error = String(e); }
	}
	onMount(() => {
		const timer = setInterval(() => void poll(), 250);
		return () => { alive = false; clearInterval(timer); void stop(); };
	});
	$effect(() => { if (disabled && active) void stop(); });
</script>

<div class="space-y-2 rounded-md border p-3">
	<div class="flex flex-wrap items-center gap-2">
		{#if original}
			<Button size="sm" variant="outline" disabled={disabled || loading || !original.video_id} onclick={() => original && start(original)}>
				{t('plus_repair.original_preview')} {original.duration ?? ''}
			</Button>
		{/if}
		<Button size="sm" variant="outline" disabled={disabled || loading || !candidate} onclick={() => candidate && start(candidate)}>
			{t('plus_repair.candidate_preview')} {candidate?.duration ?? ''}
		</Button>
		{#if active}<Button size="sm" variant="ghost" onclick={stop}>{t('plus_repair.stop')}</Button>{/if}
	</div>
	{#if active}
		<div class="truncate text-sm">{active.title} — {active.artists}</div>
		{#if loading}<p role="status" class="text-xs">{t('common.loading')}</p>
		{:else}
			<div class="flex items-center gap-2">
				<Button size="sm" variant="outline" onclick={toggle}>{paused ? t('plus_repair.preview_resume') : t('plus_repair.preview_pause')}</Button>
				<span class="text-xs tabular-nums">{time(position)}</span>
				<input type="range" min="0" max={duration || 1} step="0.5" value={Math.min(position,duration || 1)}
					disabled={!duration} aria-label={t('plus_repair.preview_seek')} class="min-w-0 flex-1"
					onchange={e => seek(Number(e.currentTarget.value))} />
				<span class="text-xs tabular-nums">{duration ? time(duration) : '—'}</span>
			</div>
		{/if}
	{/if}
	{#if error}<p role="alert" class="text-xs text-destructive">{error}</p>{/if}
	<p class="text-xs text-muted-foreground">{t('plus_repair.preview_hint')}</p>
</div>
