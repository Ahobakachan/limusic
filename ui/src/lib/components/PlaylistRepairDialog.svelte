<script lang="ts">
	import { onMount } from 'svelte';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import * as api from '$lib/api';
	import type { SongItem } from '$lib/api';
	import { flaggedIssues, highConfidenceReplacement, replacementCandidates, type RepairIssue, type RepairChoice } from '$lib/playlist-repair';
	import { displayedSong } from '$lib/track-metadata.svelte';
	import { importError } from '$lib/import.svelte';
	import { t } from '$lib/i18n.svelte';

	let { readRows, apply, onClose, editable, busy }: {
		readRows: () => Promise<{items:SongItem[]; expected?:number}>;
		apply: (choices: RepairChoice[]) => Promise<number>;
		onClose: () => void;
		editable: boolean;
		busy: boolean;
	} = $props();

	let rows = $state.raw<SongItem[]>([]);
	let expected = $state<number | undefined>();
	let issues = $state<RepairIssue[]>([]);
	let choices = $state<Record<string, SongItem[]>>({});
	let selected = $state<Record<string, string>>({});
	let phase = $state<'idle'|'load'|'deep'|'search'|'apply'>('idle');
	let progress = $state('');
	let error = $state('');
	let completed = $state(0);
	let generation = 0;
	const locked = $derived(phase !== 'idle' || busy);
	const selectedChoices = $derived(issues.flatMap(issue => {
		const candidate = choices[issue.key]?.find(c => c.video_id === selected[issue.key]);
		return candidate && issue.song.set_video_id && issue.song.video_id ? [{original: issue.song, candidate}] : [];
	}));

	onMount(() => {
		void scan();
		return () => { generation++; };
	});
	function stop() { if (phase === 'apply') return; generation++; phase = 'idle'; progress = ''; }
	async function scan() {
		const g = ++generation;
		phase = 'load'; error = ''; choices = {}; selected = {}; completed = 0;
		try {
			const fresh = await readRows();
			if (generation !== g) return;
			rows = fresh.items; expected = fresh.expected; issues = flaggedIssues(rows);
		} catch(e) { if (generation === g) error = importError(e); }
		finally { if (generation === g) phase = 'idle'; }
	}
	async function deepScan() {
		if (locked) return;
		const g = ++generation;
		phase = 'deep'; error = ''; progress = '';
		const checked = new Map<string, {status: string; reason?: string}>();
		let visited = 0;
		try {
			for (const [index,song] of rows.entries()) {
				if (generation !== g) return;
				progress = `${++visited}/${rows.length}`;
				if (song.unavailable || !song.video_id) continue;
				let result = checked.get(song.video_id);
				if (!result) {
					result = await api.repairProbe(song.video_id);
					checked.set(song.video_id, result);
				}
				if (generation !== g) return;
				if (result.status !== 'OK') {
					const key = song.set_video_id ?? `index:${index}`;
					if (!issues.some(i => i.key === key)) issues = [...issues, {key, song, index, status: 'refused' as const, reason: result.reason ?? result.status}].sort((a,b) => a.index-b.index);
				}
			}
		} catch(e) { if (generation === g) error = importError(e); }
		finally { if (generation === g) phase = 'idle'; }
	}
	async function findCandidates(which: RepairIssue[]) {
		if (locked) return;
		const g = ++generation;
		phase = 'search'; error = ''; progress = '';
		let visited = 0;
		const found = new Map<string, SongItem[]>();
		try {
			for (const issue of which) {
				if (generation !== g) return;
				progress = `${++visited}/${which.length}`;
				if (!issue.song.set_video_id || !issue.song.video_id) continue;
				const display = displayedSong(issue.song);
				const original = {...issue.song, title:display.title, artists:display.artists};
				const query = [original.artists, original.title].filter(Boolean).join(' ');
				if (!query) continue;
				let matches = found.get(query);
				if (!matches) {
					matches = await api.repairSearch(query);
					found.set(query, matches);
				}
				if (generation !== g) return;
				const candidates = replacementCandidates(original, matches).slice(0,12);
				choices[issue.key] = candidates;
				selected[issue.key] = highConfidenceReplacement(original,candidates)?.video_id ?? '';
			}
		} catch(e) { if (generation === g) error = importError(e); }
		finally { if (generation === g) phase = 'idle'; }
	}

	let confirming = $state(false);
	async function applySelected() {
		if (!editable || locked || !selectedChoices.length) return;
		const planned = selectedChoices;
		confirming = false;
		phase = 'apply'; error = '';
		try {
			const n = await apply(planned);
			completed += n;
			const done = new Set(planned.slice(0,n).map(p=>p.original.set_video_id));
			issues = issues.filter(i=>!done.has(i.song.set_video_id));
			if (n !== planned.length) error = t('plus_repair.batch_interrupted');
			// Reload after writes. A later deep scan must never probe the deleted occurrences.
			try {
				const fresh = await readRows();
				rows = fresh.items;
				expected = fresh.expected;
				const current = new Set(rows.map(s => s.set_video_id).filter(Boolean));
				issues = issues.filter(i => !i.song.set_video_id || current.has(i.song.set_video_id));
			} catch(e) {
				rows = []; // require an explicit rescan before probing again
				error = [error, importError(e)].filter(Boolean).join(' — ');
			}
		} catch(e) { error = importError(e); }
		finally { phase = 'idle'; }
	}
</script>

<Dialog.Root open onOpenChange={open => { if (!open && phase !== 'apply' && !busy) onClose(); }}>
	<Dialog.Content class="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
		<Dialog.Header>
			<Dialog.Title>{t('plus_repair.scan')}</Dialog.Title>
			<Dialog.Description>{t('plus_repair.scan_description')}</Dialog.Description>
		</Dialog.Header>
		<div class="flex flex-wrap items-center gap-2">
			<Button variant="outline" onclick={scan} disabled={locked}>{t('plus_repair.rescan')}</Button>
			<Button variant="outline" onclick={deepScan} disabled={locked || !rows.length}>{t('plus_repair.deep_scan')}</Button>
			{#if editable}<Button variant="outline" onclick={() => findCandidates(issues)} disabled={locked || !issues.length}>{t('plus_repair.find_all')}</Button>{/if}
			{#if phase !== 'idle' && phase !== 'apply'}<Button variant="outline" onclick={stop}>{t('plus_repair.stop')}</Button>{/if}
		</div>
		<p class="text-sm text-muted-foreground" role="status">{t('plus_repair.scan_counts',{total:rows.length, issues:issues.length, completed})}
			{#if phase !== 'idle'} — {progress || t('common.loading')}{/if}</p>
		{#if expected !== undefined && expected > rows.length && phase !== 'load'}
			<p class="text-xs text-muted-foreground">{t('plus_repair.omitted',{count:expected-rows.length})}</p>
		{/if}
		{#if error}<p role="alert" class="rounded-md border border-destructive/50 p-2 text-sm text-destructive">{error}</p>{/if}
		{#if issues.length}
			<div class="max-h-[48vh] space-y-3 overflow-y-auto">
				{#each issues as issue (issue.key)}
					<div class="space-y-2 rounded-md border p-3">
						<div class="flex items-start justify-between gap-2">
							<div class="min-w-0">
								<p class="font-medium">{issue.index + 1}. {issue.song.title}</p>
								<p class="text-sm text-muted-foreground">{issue.song.artists} · {issue.song.duration ?? ''}</p>
								<p class="text-xs text-muted-foreground">{issue.status === 'flagged' ? t('plus_repair.flagged') : t('plus_repair.refused')} {issue.reason ?? ''}</p>
							</div>
							{#if editable && issue.song.set_video_id && issue.song.video_id}
								<Button size="sm" variant="outline" disabled={locked} onclick={()=>findCandidates([issue])}>{t('plus_repair.find')}</Button>
							{/if}
						</div>
						{#if !issue.song.set_video_id || !issue.song.video_id}
							<p class="text-xs text-muted-foreground">{t('plus_repair.no_occurrence')}</p>
						{:else if choices[issue.key]}
							<select aria-label={t('plus_repair.choose')} class="w-full rounded-md border bg-background p-2 text-sm" disabled={locked}
								bind:value={selected[issue.key]}>
								<option value="">{t('plus_repair.skip')}</option>
								{#each choices[issue.key] as candidate (candidate.video_id)}
									<option value={candidate.video_id}>{candidate.title} — {candidate.artists} · {candidate.duration ?? ''}</option>
								{/each}
							</select>
							{#if !choices[issue.key].length}<p class="text-xs text-muted-foreground">{t('plus_repair.no_results')}</p>{/if}
						{/if}
					</div>
				{/each}
			</div>
		{:else if phase === 'idle'}<p class="text-sm">{t('plus_repair.no_flagged')}</p>{/if}
		<p class="text-xs text-muted-foreground">{t('plus_repair.deep_limit')}</p>
		{#if confirming}
			<div class="rounded-md border p-3 text-sm">
				<p>{t('plus_repair.confirm_batch',{count:selectedChoices.length})}</p>
				<div class="mt-2 flex justify-end gap-2">
					<Button variant="outline" onclick={()=>confirming=false}>{t('common.close')}</Button>
					<Button onclick={applySelected} disabled={locked || !selectedChoices.length}>{t('plus_repair.replace_selected',{count:selectedChoices.length})}</Button>
				</div>
			</div>
		{/if}
		<Dialog.Footer>
			<Button variant="outline" onclick={onClose} disabled={phase === 'apply' || busy}>{t('common.close')}</Button>
			{#if editable && !confirming}<Button disabled={locked || !selectedChoices.length} onclick={()=>confirming=true}>{t('plus_repair.replace_selected',{count:selectedChoices.length})}</Button>{/if}
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
