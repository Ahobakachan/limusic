<script lang="ts">
	import { setWebPref } from '$lib/webprefs';
	import { untrack, tick } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { MediaQuery } from 'svelte/reactivity';
	import { HugeiconsIcon } from '@hugeicons/svelte';
	import {
		PlayIcon,
		PencilEdit02Icon,
		Delete02Icon,
		MoreVerticalIcon,
		Radio02Icon,
		ArrowUpNarrowWideIcon,
		ArrowDownWideNarrowIcon,
		ArrowDownBigIcon,
		DashboardSquare02Icon,
		PlayListAddIcon,
		Share08Icon,
		BookmarkAdd02Icon,
		BookmarkCheck02Icon,
		BookmarkMinus02Icon,
		ListRestartIcon,
		Sorting01Icon,
		ArrowUpDownIcon,
		ComputerIcon,
		SpotifyIcon,
		Search01Icon
	} from '@hugeicons/core-free-icons';
	import { Button, buttonVariants } from '$lib/components/ui/button';
	import { cn } from '$lib/utils';
	import { Switch } from '$lib/components/ui/switch';
	import * as RadioGroup from '$lib/components/ui/radio-group';
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import LimusicLoader from '$lib/components/LimusicLoader.svelte';
	import TrackRow from '$lib/components/TrackRow.svelte';
	import PlaylistReplacementDialog from '$lib/components/PlaylistReplacementDialog.svelte';
	import PlaylistRepairDialog from '$lib/components/PlaylistRepairDialog.svelte';
	import { addedReplacement, type RepairChoice } from '$lib/playlist-repair';
	import TrackColumns, { chosen, loadMyPlays, myPlays } from '$lib/components/TrackColumns.svelte';
	import { availableColumns, fitColumns } from '$lib/trackcolumns';
	import TrackSelectionBar from '$lib/components/TrackSelectionBar.svelte';
	import TrackSelectButton from '$lib/components/TrackSelectButton.svelte';
	import { displayedSong } from '$lib/track-metadata.svelte';
	import { trackSelection } from '$lib/selection.svelte';
	import { subtitleCount, withSubtitleCount } from '$lib/trackcount';
	import EditPlaylistDialog from '$lib/components/EditPlaylistDialog.svelte';
	import TrackFilter, { filterTracks } from '$lib/components/TrackFilter.svelte';
	import PlaylistSuggestions from '$lib/components/PlaylistSuggestions.svelte';
	import ErrorState from '$lib/components/ErrorState.svelte';
	import NowPlayingPill from '$lib/components/NowPlayingPill.svelte';
	import ShuffleMark from '$lib/components/ShuffleMark.svelte';
	import ShuffleMenu from '$lib/components/ShuffleMenu.svelte';
	import * as api from '$lib/api';
	import { ON_REPEAT_ID } from '$lib/api';
	import type { BrowseItem, PlaylistPage, SongItem } from '$lib/api';
	import { playlistGesture, type RowPress } from '$lib/playlist-gesture';
	import { playlistDrop } from '$lib/playlist-drop.svelte';
	import { copyDropAllowed, playlistDragPlan } from '$lib/playlist-drop';
	import { planGroupMove, groupPositionBoundary, canDropGroupAt, orderReadbackStatus, applyPlaylistMove, planRestoreOrder, appendPlaylistPage, type PlaylistMove } from '$lib/reorder';
	import { getCached, putCached, invalidateCachedPrefix } from '$lib/pagecache';
	import { thumb } from '$lib/thumb';
	import { appearance } from '$lib/theme.svelte';
	import { anchorMenu, fitMenu, NO_ANCHOR } from '$lib/menu';
	import { rowWindow } from '$lib/rows';
	import { rowScroller } from '$lib/rows.svelte';
	import { restoreTo } from '$lib/scrollrestore';
	import { t } from '$lib/i18n.svelte';
	import SpotifyGapsDialog from '$lib/components/SpotifyGapsDialog.svelte';
	import { imp, updateFromSpotify, importError, openImportForPlaylist } from '$lib/import.svelte';
	import * as Dialog from '$lib/components/ui/dialog';

	import {
		SORTS,
		METADATA_SORTS,
		isMetadataSort,
		fetchSort,
		persistedSort,
		sortSongs,
		storedExactly,
		type SortKey
	} from '$lib/sort';
	import {
		addPick,
		addSongsToPlaylist,
		savedIn,
		ui,
		addToLibrary,
		auth,
		library,
		ownedByUser,
		removeFromLibrary,
		enqueue,
		isSaved,
		isSynced,
		playback,
		openAddToPlaylist,
		openAddManyToPlaylist,
		openShare,
		playFrom,
		shuffleFrom,
		shuffleModeFor,
		startRadio,
		toast,
		toggleSaved,
		bumpLibraryTrackCount,
		noteSavedIn,
		noteUnsavedFrom,
		setRating,
		patchLibraryPlaylist,
		forgetPlaylist,
		lastPlaylistAdd,
		lastPlaylistRemove,
		refreshLocalPlaylists
	} from '$lib/player.svelte';

	// `$state.raw`, not `$state`: a deep proxy makes every read of a row go through a trap and
	// create a signal, and this list runs to five figures. Measured at 5,000 rows, one filter pass
	// is 0.6ms over a plain array and 6.4ms through the proxy, and both the filter box and a local
	// sort do that pass on every keystroke and on every continuation page that lands. Raw is safe
	// here because every write below reassigns the whole object (`pl = { ...pl, … }`); nothing
	// mutates `pl` in place. Keep it that way, or the page stops updating.
	let pl = $state.raw<PlaylistPage | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let loadingMore = $state(false);
	let moreError = $state(false);
	// State so the end-of-window effect runs again once a page has fully settled: `pl` lands a
	// microtask before this clears, and a rerun in between would get the finished promise back.
	let inflight = $state.raw<Promise<void> | null>(null);
	// The delete confirmation dialog, and the request it is waiting on.
	let confirmingDelete = $state(false);
	let deleting = $state(false);

	// --- drag to reorder ---------------------------------------------------------------------
	let dragFrom = $state<number | null>(null);
	// `dropAt` is the index the dragged row goes in front of.
	let dropAt = $state<number | null>(null);
	let moving = $state(false);
	let dragIds = $state.raw<ReadonlySet<string>>(new Set());
	let movePosition = $state<number | undefined>(1);
	let preparingMove = $state(false);
	let dragSongs: SongItem[] = [];
	let dragOrder: readonly SongItem[] = [];
	let copyDrag = false;

	function clearDrag() {
		dragFrom = null;
		dropAt = null;
		dragIds = new Set();
		dragSongs = []; dragOrder = []; copyDrag = false; playlistDrop.active = false; playlistDrop.target = '';
	}

	function selectedIds(): Set<string> | null {
		const ids = selection.songs.map((song) => song.set_video_id);
		if (selection.pending || selection.hidden || selection.selectingAll ||
			ids.length !== selection.count || ids.some((id) => !id)) return null;
		const set = new Set(ids as string[]);
		return set.size === selection.count && set.size ? set : null;
	}

	function dragPlan(n: number) {
		const row = shown[n];
		if (!row || moving || preparingMove || resorting || updatingFromSpotify || repairApplying) return null;
		// In normal playback mode use the actual row occurrence, not selection.visibleKeys.
		const group = selection.active ? {
			songs: selection.songs, ids: selectedIds(),
			ready: selection.has(selection.visibleKeys[n]) &&
				!selection.pending && !selection.hidden && !selection.selectingAll
		} : undefined;
		return playlistDragPlan(row, canReorder, !ui.addPending, group);
	}
	function rowDraggable(n: number) {
		const row = shown[n];
		return !!row && !moving && !preparingMove && !resorting && !updatingFromSpotify && !repairApplying &&
			((canReorder && !!row.set_video_id) || (!ui.addPending && !!row.video_id && !row.unavailable)) &&
			(!selection.active || (selection.has(selection.visibleKeys[n]) &&
				!selection.pending && !selection.hidden && !selection.selectingAll));
	}
	function sameDragRow(a: SongItem | undefined, b: SongItem) {
		return a === b || (!!a && !!b.set_video_id && a.set_video_id === b.set_video_id && a.video_id === b.video_id);
	}

	function sidebarTarget(targetId: string) {
		const target = library.items.find(p => p.id === targetId);
		if (!copyDrag || !target || targetId === api.LIKED_MUSIC_ID || targetId === api.ON_REPEAT_ID ||
			ui.addPending || savedIn.readOnly.includes(targetId) ||
			(!api.isLocalPlaylist(targetId) && !auth.account?.signedIn) ||
			!copyDropAllowed(target, id, dragSongs, api.isLocalPlaylist, api.isLocalId)) return undefined;
		return target;
	}

	function armRow(n: number): RowPress | undefined {
		const item = shown[n];
		if (!item || moving || preparingMove || resorting || updatingFromSpotify || repairApplying) return;
		const selecting = selection.active;
		const key = selection.visibleKeys[n];
		const pid = id, epoch = auth.epoch;
		const current = () => pid === id && epoch === auth.epoch;
		return {
			hold() {
				if (selecting || selection.active || !current() || !key || selection.visibleKeys[n] !== key ||
					!sameDragRow(shown[n], item) || moving || preparingMove || resorting || updatingFromSpotify || repairApplying) return false;
				selection.enter();
				if (!selection.has(key)) selection.toggle(key);
				return true;
			},
			beginDrag() {
				if (!current() || !rowDraggable(n) || selection.active !== selecting ||
					(selecting && selection.visibleKeys[n] !== key) || !sameDragRow(shown[n], item)) return false;
				const plan = dragPlan(n);
				if (!plan) return false;
				dragSongs = plan.songs;
				dragIds = plan.reorderIds;
				copyDrag = plan.copy;
				dragOrder = shown;
				dragFrom = n;
				playlistDrop.active = copyDrag;
				return true;
			},
			aim(x, y) {
				if (!current() || dragFrom === null || !scrollerEl) {
					playlistDrop.target = ''; dropAt = null; return;
				}
				const hit = document.elementFromPoint(x,y);
				const box = scrollerEl.getBoundingClientRect();
				const row = hit?.closest<HTMLElement>('[data-playlist-index]');
				// Reorder takes priority inside the playlist, completely independent of sidebar.
				if (row && scrollerEl.contains(row) && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) {
					playlistDrop.target = '';
					const r = row.getBoundingClientRect();
					const target = Number(row.dataset.playlistIndex) + (y < r.top + r.height / 2 ? 0 : 1);
					dropAt = canReorder && dragIds.size && canDropGroupAt(shown, dragIds, target, !!pl?.continuation)
						? target : null;
					return;
				}
				dropAt = null;
				const targetId = hit?.closest<HTMLElement>('[data-playlist-copy-target]')?.dataset.playlistCopyTarget;
				playlistDrop.target = targetId && sidebarTarget(targetId) ? targetId : '';
			},
			drop() {
				if (current() && dragFrom !== null) {
					const target = sidebarTarget(playlistDrop.target);
					if (target) void addSongsToPlaylist(target, [...dragSongs]);
					else if (canReorder && dragIds.size && dropAt !== null) {
						// A refresh must not silently reinterpret the drop's numeric boundary.
						if (dragOrder.every((r,i) => sameDragRow(shown[i],r))) void moveGroup(dragIds, dropAt);
						else toast.error(t('selection.move_stale'));
					}
				}
				clearDrag();
			},
			cancel: clearDrag
		};
	}

	// Read the account order, not an optimistic cache or an explicit alternate sort.
	async function readMovePage(pid: string, epoch: number, requireManual = true): Promise<PlaylistPage> {
		const check = () => { if (epoch !== auth.epoch || pid !== id) throw new Error(t('selection.move_invalid')); };
		check();
		let fresh = await api.getPlaylist(pid);
		check();
		if (requireManual && fresh.sortMenu?.selected && fresh.sortMenu.selected !== 'default')
			throw new Error(t('selection.move_manual_required'));
		const tokens = new Set<string>();
		while (fresh.continuation) {
			check();
			const token = fresh.continuation;
			if (tokens.has(token)) throw new Error(t('selection.move_not_confirmed'));
			tokens.add(token);
			const more = await api.getPlaylistMore(token);
			fresh = { ...fresh, items: appendPlaylistPage(fresh.items, more.items), continuation: more.continuation };
		}
		check();
		return fresh;
	}

	function sameOrder(a: SongItem[], b: SongItem[]) {
		return orderReadbackStatus(a, b, false, true) === 'match';
	}

	async function verifyStep(pid: string, epoch: number, expected: SongItem[]) {
		let fresh = await readMovePage(pid, epoch);
		if (!sameOrder(expected, fresh.items)) {
			await new Promise(resolve => setTimeout(resolve, 750));
			fresh = await readMovePage(pid, epoch);
		}
		if (!sameOrder(expected, fresh.items)) throw new Error(t('selection.move_not_confirmed'));
		return fresh;
	}

	async function writeSteps(pid: string, epoch: number, fresh: PlaylistPage, steps: PlaylistMove[]) {
		for (const step of steps) {
			if (pid !== id || epoch !== auth.epoch) throw new Error(t('selection.move_invalid'));
			const expected = applyPlaylistMove(fresh.items, step);
			await api.moveInPlaylist(pid, step.id, step.before);
			fresh = await verifyStep(pid, epoch, expected);
		}
		return fresh;
	}

	let moveFailure = $state('');
	function showSavedMove(pid: string, fresh: PlaylistPage) {
		invalidateCachedPrefix(`playlist:${pid}`);
		pl = fresh;
		// The actual account's manual order is authoritative on the next launch.
		rememberSort(pid, true);
		cacheCurrent();
	}

	async function moveGroup(ids: ReadonlySet<string>, boundary: number) {
		if (!pl || !canReorder || moving || preparingMove) return;
		const snapshot = pl.items;
		const snapshotComplete = !pl.continuation;
		const pid = id, epoch = auth.epoch;
		const local = api.isLocalPlaylist(pid);
		let original: PlaylistPage | undefined;
		let wrote = false;
		moving = true;
		moveFailure = '';
		try {
			// Preflight against the real, complete account order. The loaded prefix must still
			// match the gesture snapshot, otherwise its numeric boundary is stale.
			original = await readMovePage(pid, epoch);
			if (orderReadbackStatus(snapshot, original.items, false, snapshotComplete) !== 'match')
				throw new Error(t('selection.move_stale'));
			const plan = planGroupMove(original.items, ids, boundary);
			if (!plan) throw new Error(t('selection.move_invalid'));
			if (!plan.moves.length) { showSavedMove(pid, original); return; }
			wrote = true;
			let saved: PlaylistPage;
			if (local) {
				await api.moveManyInPlaylist(pid, plan.moves.map(({ id, before }) => [id, before]));
				saved = await verifyStep(pid, epoch, plan.items);
			} else {
				// Batch edits are not assumed atomic or sequential on YouTube. Confirm each
				// individual mutation before proceeding to its dependent successor.
				saved = await writeSteps(pid, epoch, original, plan.moves);
			}
			showSavedMove(pid, saved);
			toast.success(t('selection.move_saved'));
		} catch (e) {
			if (pid !== id || epoch !== auth.epoch) return;
			invalidateCachedPrefix(`playlist:${pid}`);
			let recovered = false;
			try {
				let actual = await readMovePage(pid, epoch);
				if (wrote && original) {
					const restore = planRestoreOrder(actual.items, original.items, ids);
					if (restore) {
						actual = await writeSteps(pid, epoch, actual, restore);
						recovered = sameOrder(original.items, actual.items);
					}
				}
				if (pid !== id || epoch !== auth.epoch) return;
				showSavedMove(pid, actual);
			} catch {
				// A refused or interrupted rollback is not success. Reload actual account state.
				if (pid !== id || epoch !== auth.epoch) return;
				await load(pid);
			}
			if (pid !== id || epoch !== auth.epoch) return;
			moveFailure = t(recovered ? 'selection.move_restored' : wrote ? 'selection.move_partial' : 'selection.move_not_started', { error: String(e) });
			toast.error(moveFailure);
		} finally {
			if (local) refreshLocalPlaylists();
			moving = false;
		}
	}

	let replacementTarget = $state.raw<SongItem | null>(null);
	let repairOpen = $state(false);
	let repairApplying = $state(false);
	async function scanRepairRows() {
		const fresh = await readMovePage(id, auth.epoch, false);
		return {items: fresh.items, expected: subtitleCount(fresh.subtitle)};
	}
	async function applyRepairBatch(choices: RepairChoice[]) {
		if (!editable || moving || preparingMove || updatingFromSpotify || repairApplying) return 0;
		const pid = id, epoch = auth.epoch;
		repairApplying = true;
		let done = 0;
		try {
			for (const {original, candidate} of choices) {
				if (pid !== id || epoch !== auth.epoch || updatingFromSpotify) break;
				if (!await replaceTrack(candidate, original)) break;
				done++;
			}
			return done;
		} finally { repairApplying = false; }
	}
	async function replaceTrack(candidate: SongItem, batchTarget?: SongItem): Promise<boolean> {
		const target = batchTarget ?? replacementTarget;
		if (!target?.set_video_id || !pl || !editable || moving || preparingMove || updatingFromSpotify || api.isLocalPlaylist(id)) return false;
		const pid = id, epoch = auth.epoch;
		const current = () => pid === id && epoch === auth.epoch;
		moving = true;
		moveFailure = '';
		let added = false;
		let removed = false;
		try {
			const initial = await readMovePage(pid, epoch);
			const original = initial.items.find(r => r.set_video_id === target.set_video_id && r.video_id === target.video_id);
			const ids = initial.items.map(r => r.set_video_id);
			if (!original || ids.some(v => !v) || new Set(ids).size !== ids.length || candidate.video_id === target.video_id)
				throw new Error(t('selection.move_stale'));
			// Check the catalog candidate before inserting, then identify the newly added occurrence
			// even if the playlist already contains another copy of that video.
			if (candidate.is_upload) {
				await api.repairVerifyUpload(candidate.video_id);
			} else {
				const details = await api.song(candidate.video_id);
				if (!current() || details.video_id !== candidate.video_id || details.unavailable) throw new Error(t('plus_repair.candidate_failed'));
			}
			// A batch must not substitute a row with a candidate the account's player refuses.
			// This is still a catalog check, not a proof of stream decoding.
			if (batchTarget && !candidate.is_upload) {
				const probe = await api.repairProbe(candidate.video_id);
				if (!current() || probe.status !== 'OK') throw new Error(probe.reason ?? t('plus_repair.candidate_failed'));
			}
			if (!current() || updatingFromSpotify) throw new Error(t('selection.move_invalid'));
			added = true; // the request might reach YouTube even if its response is lost
			if (!await api.addToPlaylist(pid, candidate.video_id, true)) throw new Error(t('plus_repair.candidate_failed'));
			let fresh = await readMovePage(pid, epoch);
			let row = addedReplacement(initial.items, fresh.items, candidate.video_id);
			if (!row) {
				await new Promise(resolve => setTimeout(resolve,750));
				fresh = await readMovePage(pid, epoch);
				row = addedReplacement(initial.items, fresh.items, candidate.video_id);
			}
			if (!row?.set_video_id) throw new Error(t('plus_repair.candidate_failed'));
			const insert = { id: row.set_video_id, before: target.set_video_id };
			const expectedInserted = applyPlaylistMove(fresh.items, insert);
			if (expectedInserted !== fresh.items) {
				await api.moveInPlaylist(pid, insert.id, insert.before);
				fresh = await verifyStep(pid, epoch, expectedInserted);
			}
			if (!current()) throw new Error(t('selection.move_invalid'));
			// The original is removed only after the new row is confirmed directly before it.
			const expectedFinal = fresh.items.filter(r => r.set_video_id !== target.set_video_id);
			removed = true; // report ambiguous writes honestly, even if the request throws
			await api.removeFromPlaylist(pid, target.video_id, target.set_video_id);
			fresh = await verifyStep(pid, epoch, expectedFinal);
			showSavedMove(pid, fresh);
			if (!batchTarget) replacementTarget = null;
			if (!batchTarget) toast.success(t('plus_repair.replaced'));
			return true;
		} catch (e) {
			invalidateCachedPrefix(`playlist:${pid}`);
			if (!current()) return false;
			moveFailure = t(removed ? 'plus_repair.verify_failed' : added ? 'plus_repair.added_not_replaced' : 'plus_repair.replace_failed', {error:String(e)});
			if (!batchTarget) replacementTarget = null;
			try {
				const actual = await readMovePage(pid,epoch);
				if (current()) showSavedMove(pid, actual);
			} catch { if (current()) await load(pid); }
			toast.error(moveFailure);
			return false;
		} finally { moving = false; }
	}

	async function prepareGroupMove() {
		if (preparingMove || moving) return;
		preparingMove = true;
		try {
			if (!await loadAll()) toast.error(t('selection.move_invalid'));
		} finally { preparingMove = false; }
	}

	function moveToPosition() {
		if (!pl || pl.continuation || !canReorder || moving || preparingMove) return;
		const ids = selectedIds();
		const boundary = ids && movePosition !== undefined
			? groupPositionBoundary(pl.items, ids, movePosition) : null;
		if (!ids || boundary === null) { toast.error(t('selection.move_invalid')); return; }
		void moveGroup(ids, boundary);
	}


	$effect(() => {
		id;
		auth.epoch;
		clearDrag();
		movePosition = 1;
		moveFailure = '';
		replacementTarget = null;
		repairOpen = false;
	});
	// A random song's cover, the hero backdrop when the playlist has no cover of its own.
	let bgImage = $state<string | null>(null);

	// ⋯ options menu, positioned `fixed` at the button so it isn't clipped (matches TrackRow).
	let menuOpen = $state(false);
	let anchor = $state(NO_ANCHOR);

	// "Edit playlist": name, description, visibility and a cover of your own.
	let editing = $state(false);
	// The header's description, clamped to two lines until "More" is pressed.
	let expanded = $state(false);
	// ponytail: character count, not a measured overflow. It only decides whether the More button
	// is worth drawing, and a blurb that short reads fine in full either way; measure the paragraph
	// (and re-measure on resize) only if the button starts showing up under one-liners.
	const longDescription = $derived((pl?.description?.length ?? 0) > 120);
	// The artwork on the page: whatever the user picked on this machine, else YouTube's own.
	const art = $derived(thumb(pl?.cover ?? pl?.thumbnail, 400));

	// Header filter box: matches title / artist / album over the rows loaded so far.
	//
	// Two values, not one. `query` is what the input holds, so typing never waits on anything.
	// `applied` is what the list is actually narrowed by, and it lags by `FILTER_DEBOUNCE_MS`,
	// because the two things a query sets off are both expensive: a pass over every loaded row
	// (five figures on Liked Music), and `loadAll()`, which is up to 50 sequential requests for
	// the pages a filter has to cover. Typing "beat" should not start that walk at "b".
	const FILTER_DEBOUNCE_MS = 300;
	let query = $state('');
	let applied = $state('');
	let filterTimer: ReturnType<typeof setTimeout> | undefined;
	// Set when the box takes focus, so the walk below starts while the query is still being typed
	// rather than after it: on a 4,000-track playlist that walk is 40 chained requests (#316).
	let searchOpened = $state(false);
	$effect(() => {
		const q = query;
		// Clearing the box is instant: there is nothing to compute and nothing to fetch, and a
		// list that stays narrowed for a third of a second after you hit the ✕ reads as broken.
		if (!q.trim()) {
			clearTimeout(filterTimer);
			applied = '';
			return;
		}
		filterTimer = setTimeout(() => (applied = q), FILTER_DEBOUNCE_MS);
		return () => clearTimeout(filterTimer);
	});

	const id = $derived(page.params.id ?? '');
	const nowId = $derived(playback.now?.videoId);
	// The liked-music auto-playlist isn't a user playlist — no rename/delete, but shuffle is fine.
	const isLiked = $derived(id === api.LIKED_MUSIC_ID);
	// On Repeat is built locally from play counts: no artwork, and no radio to seed autoplay from.
	const isOnRepeat = $derived(id === ON_REPEAT_ID);
	// Kept on this machine (#251): no YouTube item behind it, so no radio and nothing to share, and
	// every row is already here (no pages to walk).
	const isLocalList = $derived(api.isLocalPlaylist(id));
	// Imported from a Spotify link (#375): the header offers to bring it up to date with Spotify,
	// and the menu to keep it up to date on its own.
	let spotify = $state<api.SpotifySource | null>(null);
	let gapsOpen = $state(false);
	let bindingSpotify = $state(false);
	let spotifyLink = $state('');
	let spotifyBusy = $state(false);
	let spotifyError = $state('');
	$effect(() => {
		const pid = id;
		const epoch = auth.epoch;
		spotify = null;
		gapsOpen = false;
		bindingSpotify = false;
		spotifyError = '';
		api.importSource(pid).then(src => {
			if (pid === id && epoch === auth.epoch) spotify = src;
		}).catch(() => {});
	});
	function openSpotifyBinding() {
		spotifyLink = spotify?.url ?? '';
		spotifyError = '';
		bindingSpotify = true;
	}
	async function bindSpotify() {
		if (!spotifyLink.trim() || spotifyBusy) return;
		const pid = id, epoch = auth.epoch;
		spotifyBusy = true; spotifyError = '';
		try {
			const source = await api.importBindSource(pid, spotifyLink.trim());
			if (pid !== id || epoch !== auth.epoch) return;
			spotify = source;
			bindingSpotify = false;
			toast.success(t('import.source_bound'));
		} catch(e) { if (pid === id && epoch === auth.epoch) spotifyError = importError(e); }
		finally { spotifyBusy = false; }
	}
	async function setAutoUpdate(on: boolean) {
		const src = spotify;
		if (!src || spotifyBusy) return;
		spotifyBusy = true;
		try { await api.importSetAuto(id, on); src.auto = on; }
		catch (e) { toast.error(importError(e)); }
		finally { spotifyBusy = false; }
	}
	async function setAddOnly(on: boolean) {
		const src = spotify;
		if (!src || spotifyBusy) return;
		spotifyBusy = true;
		try { await api.importSetAddOnly(id, on); src.addOnly = on; }
		catch(e) { toast.error(importError(e)); }
		finally { spotifyBusy = false; }
	}

	const updatingFromSpotify = $derived(imp.snapshot?.update === id);
	// YouTube's auto-built 2x2 collage of the first four tracks. It comes off yt3 with an `=s<size>`
	// suffix; every cover somebody actually chose (uploaded here, in YTM, or in Studio) arrives as
	// `=w<n>-h<n>-...` or straight off i.ytimg. Checked against live browse responses, 2026-09-02.
	const COLLAGE = /yt3\.(ggpht|googleusercontent)\.com\/.*=s\d+/;
	// The backdrop: a cover the playlist really has, else a random song's art. The collage isn't a
	// cover anyone picked, and blown up behind the header it just repeats the rows below it.
	// A playlist on this machine has the same problem: its thumbnail is only its first track's art.
	// Blurred (#461), it is a 96px thumbnail: the 24px blur throws away everything finer, and the
	// sharp 1200px one is what showed its pixels once stretched to the page's width.
	const backdrop = $derived.by(() => {
		const own =
			pl?.cover ??
			(pl?.thumbnail && !COLLAGE.test(pl.thumbnail) && !isLocalList ? pl.thumbnail : null);
		if (appearance.blurPlaylistHeader) return thumb(own ?? bgImage, 96);
		return thumb(own, 1200) ?? bgImage;
	});
	// Only offer rename/delete on playlists the signed-in user actually owns (backend `owned` flag).
	// A collaborative one reads `owned: false` (YouTube drops the editable header there), so the
	// owner's name on it decides instead.
	// Liked Music reports owned but can't be renamed/deleted, so exclude it explicitly.
	const editable = $derived(
		((pl?.owned ?? false) ||
			(!!pl?.collaborative &&
				ownedByUser({
					kind: 'playlist',
					id,
					title: pl?.title ?? '',
					subtitle: pl?.subtitle
				}))) &&
			!isLiked
	);
	// Saving someone else's playlist keeps it on this machine, signed in or not: YouTube has no
	// "save" for a playlist that doesn't cost an account, and the local one works offline. Your own
	// playlists, Liked Music and On Repeat are in the library already by definition.
	// Once the sync button has put it on the account, the account owns the save: removing only the
	// local copy would leave it in the library grid, so the entry hides until the user signs out.
	// On the account already (pushed from here, or saved on another device): the local copy is not
	// what holds it in the library any more, so the menu says so instead of offering a second save.
	const inAccount = $derived(
		!!auth.account?.signedIn && (isSynced(id) || library.items.some((i) => i.id === id))
	);
	const savable = $derived(!isOnRepeat && !isLiked && !editable && !inAccount);
	const savedHere = $derived(isSaved(id));
	// YouTube's header count includes rows that never make it into the list (unavailable or
	// region-blocked tracks), so it reads high. Once every page is in, we know the real number, so
	// swap it in. Until then the header's own count is the only estimate of the total there is.
	// A playlist on this machine is always all here, so its count is just the rows, in the UI's words.
	const subtitle = $derived(
		pl && isLocalList
			? pl.items.length === 1
				? t('library.songs_count_one')
				: t('library.songs_count', { count: pl.items.length })
			: pl && !pl.continuation && pl.items.length
				? withSubtitleCount(pl.subtitle ?? '', pl.items.length)
				: pl?.subtitle
	);
	// --- sorting (`$lib/sort`) ---------------------------------------------------------------
	let sort = $state<SortKey>('default');
	let desc = $state(false);
	let sortOpen = $state(false);
	let sortAnchor = $state(NO_ANCHOR);
	let preparing = $state(false);
	// A YouTube sort is a round trip, so the rows on screen are the previous order until it lands.
	// Dim them meanwhile, or picking a sort looks like it did nothing.
	let resorting = $state(false);

	const sortLabel = $derived(
		sort === 'default' ? t('sort.label') : t(`sort.${sort}`)
	);
	// "Most played" ranks by the local listening history, the same counts the Your plays column
	// shows. Read when the sort is picked, and when a list opens already on it.
	$effect(() => {
		if (sort === 'plays') untrack(loadMyPlays);
	});

	// YouTube offers a sort menu for this list, so it does the ordering — all of it except "Most
	// played", which is our own listening history and means nothing to YouTube.
	const serverSorted = $derived(!!pl?.sortMenu && sort !== 'plays' && !isMetadataSort(sort));
	// …and on a playlist we own the choice is a write, so every other client follows it.
	const storable = $derived(pl?.sortMenu?.editable ?? false);
	// Liked Music has no editable menu, but YouTube remembers whichever order it was last asked
	// for anyway. Someone else's playlist remembers nothing, so that one falls to localStorage.
	const keepsSort = $derived(!!pl?.sortMenu && (storable || isLiked));

	const sortedItems = $derived.by(() => {
		const items = pl?.items ?? [];
		// The rows already arrived in order, reversed ones included. The single order YouTube has
		// no params for is a reversed *manual* order, so that one reverse stays here.
		if (serverSorted) return sort === 'default' && desc ? items.slice().reverse() : items;
		// Liked Music is the one playlist YouTube hands back newest-addition-first.
		return sortSongs(items, sort, isLiked, desc, myPlays.counts, displayedSong);
	});

	// The rows actually on screen: the sorted list, narrowed by the header's filter box. Identical
	// to `sortedItems` with no query typed.
	const shown = $derived(filterTracks(sortedItems, applied));
	const selection = trackSelection(() => sortedItems, () => shown,
		() => `${auth.epoch}:${id}`, () => !pl?.continuation,
		// A filter's matches are only the loaded ones, and typing one walks the list anyway, so the
		// header count would be the wrong number to offer there.
		() => (filtering ? undefined : headerCount), loadAll);
	const filtering = $derived(!!applied.trim());
	// Requires default manual order, no reverse and no filter, otherwise
	// the rendered row indexes would not match `pl.items`. Not gated on `moving`: the rows stay
	// `select-none` while a move saves, or a press in that window starts a text selection.
	const canReorder = $derived(
		editable && !isOnRepeat && sort === 'default' && !desc && !filtering && !resorting && !updatingFromSpotify && !repairApplying
	);
	// YouTube's own count, which is what the subtitle under the title shows until every page is in.
	// An upper bound, not a count: it includes rows that never arrive (unavailable, region-blocked).
	// With no number to read, Select all falls back to the rows it has.
	const headerCount = $derived(subtitleCount(pl?.subtitle));

	// The track list's optional columns (`TrackColumns`): what this list can fill, and of that, what
	// the user has chosen. Not Date added on a collaborative playlist: the value it reads is what
	// "Top voted" sorts by, and it was only ever checked to be the add time where nobody votes.
	const availCols = $derived(
		availableColumns((pl?.items ?? []).map(item => ({...item, album: displayedSong(item).album || displayedSong(item).year}))).filter((c) => c !== 'added' || !pl?.collaborative)
	);
	let listPx = $state(0);
	const cols = $derived(fitColumns(availCols.filter((c) => chosen.list.includes(c)), listPx));

	// A sort has to cover the whole playlist, not the pages scrolled so far, so pull the rest in.
	// Stops on a failed page (`moreError`), on navigation, and on any pass that made no progress.
	// Answers whether it got the lot: a queue built from a short list is missing tracks for good,
	// so the caller has to be able to say so rather than quietly handing over half a playlist.
	async function loadAll(): Promise<boolean> {
		const pid = id;
		moreError = false; // a page that failed earlier gets another go on an explicit action
		while (pl?.continuation && !moreError) {
			const token = pl.continuation;
			await loadMore(headerCount);
			if (pid !== id) return false;
			if (pl?.continuation === token) break; // no progress, and nothing left to try
		}
		return !pl?.continuation;
	}

	// Sorting rows here is only honest once every page is in. A YouTube sort already covers the
	// whole list (and its continuation token pages on in that same order), so the walk is down to
	// the two orders it cannot produce: our play counts, and a reversed manual order.
	const sorting = $derived(
		serverSorted ? sort === 'default' && desc : sort !== 'default' || desc
	);

	// Everything that hands tracks to the queue goes through here first: a sorted queue is only
	// honest once every page is in.
	async function ready(): Promise<boolean> {
		if (!sorting) return true;
		if (sort === 'plays') await loadMyPlays(); // queueing before they land would sort by nothing
		if (!pl?.continuation) return true;
		preparing = true;
		try {
			return await loadAll();
		} finally {
			preparing = false;
		}
	}

	// Sorted, but a page never arrived. The queue is a snapshot, so the tracks that did not load
	// are gone from it for good — play them anyway and say so, rather than refusing to play at all
	// over one failed request. The list's own "Try again" sits at the bottom of the page.
	function warnPartial(what: 'queued' | 'added') {
		toast.error(t(what === 'queued' ? 'toasts.partial_playlist_queued' : 'toasts.partial_playlist_added'));
	}

	// One cache entry per order asked for. "No order asked for" keeps the bare key, because the
	// artist page and the community cards cache a playlist under that one too.
	const cacheKey = (pid: string, s: SortKey | null, d: boolean) =>
		!s || (s === 'default' && !d) ? `playlist:${pid}` : `playlist:${pid}:${s}${d ? ':desc' : ''}`;
	// The key the rows on screen came from, so an optimistic mutation writes back to the entry it
	// actually read and never overwrites a different order's. Set by every load.
	let loadedKey = '';

	// Only what YouTube will not hold for us goes in here: "Most played", a reversed
	// Title/Artist/Album, and any sort on a list it stores none for (someone else's playlist, a
	// radio mix). Everything else is read back off the browse response instead, so a sort changed
	// in YouTube Music turns up here too.
	const SORT_STORE = 'playlist_sort';
	type SavedSort = { sort: SortKey; desc: boolean };

	function readSort(pid: string): SavedSort | null {
		try {
			const saved = JSON.parse(localStorage.getItem(SORT_STORE) ?? '{}')[pid] as SavedSort | undefined;
			// Old Plus builds saved an explicit manual-order query after a move. Account
			// order is the source of truth; plain manual is not a local override.
			return saved?.sort === 'default' && !saved.desc ? null : saved ?? null;
		} catch {
			return null;
		}
	}

	function rememberSort(pid: string, keptByYouTube: boolean) {
		try {
			const all = JSON.parse(localStorage.getItem(SORT_STORE) ?? '{}');
			if (keptByYouTube) delete all[pid];
			else all[pid] = { sort, desc } satisfies SavedSort;
			setWebPref(SORT_STORE, JSON.stringify(all));
		} catch {
			/* a disabled or full store just means this one sort isn't remembered */
		}
	}

	function chooseSort(key: SortKey) {
		sortOpen = false;
		if (moving || preparingMove || key === sort) return;
		sort = key;
		applySort();
	}

	function toggleDesc() {
		if (moving || preparingMove) return;
		desc = !desc;
		applySort();
	}

	// A sort change is a different request, not a different view of the same one: YouTube owns the
	// order, so the rows have to come back from it. Storing the choice first is what makes the sort
	// outlive the visit and show up in YouTube Music.
	async function applySort() {
		const pid = id;
		rememberSort(pid, keepsSort && storedExactly(sort, desc));
		if (!pl?.sortMenu) {
			// Nothing to ask YouTube for. Sort the rows here instead, once they are all here.
			if (sorting) loadAll();
			return;
		}
		// Store it before re-reading, so the page that comes back is the one other clients see too.
		const store = storable ? persistedSort(sort, desc) : null;
		if (store) {
			try {
				await api.setPlaylistSort(pid, store);
			} catch (e) {
				// A failed server save must not discard the local sort preference.
				if (pid === id) rememberSort(pid, false);
				toast.error(t('toasts.sort_not_saved', { error: String(e) }));
			}
			if (pid !== id) return;
		}
		await fetchSorted(pid);
		// "Most played" and a reversed manual order are still ours to do, over the whole list.
		if (pid === id && sorting) loadAll();
	}

	// Ask YouTube for the list in the current order. `key` doubles as the identity of this request:
	// picking a second sort while the first is in the air must not let the first one land on top.
	async function fetchSorted(pid: string) {
		const key = cacheKey(pid, sort, desc);
		const current = () => pid === id && key === cacheKey(id, sort, desc);
		resorting = true;
		try {
			const fresh = await api.getPlaylist(pid, sort === 'default' && !desc ? undefined : fetchSort(sort), desc);
			putCached(key, fresh); // still the right rows for that order, superseded or not
			if (!current()) return;
			loadedKey = key;
			pl = fresh;
			if (sort === 'default' && !desc && fresh.sortMenu?.selected && fresh.sortMenu.selected !== 'default') {
				// If YouTube refused to switch the account to manual order, show what it
				// actually returned instead of enabling reorder on a different sort.
				sort = fresh.sortMenu.selected;
				resorting = false;
			}
		} catch (e) {
			if (current()) toast.error(t('toasts.sort_failed', { error: String(e) }));
		} finally {
			// Only the newest pick clears it; an older one finishing late must not un-dim the list.
			if (current()) resorting = false;
		}
	}

	// Right-anchored, unlike the ⋯ menu: this button sits at the far end of the header, so a menu
	// wider than it would run off the page opening leftwards from its left edge.
	function restoreAccountOrder() {
		if (moving || preparingMove || loading || resorting) return;
		rememberSort(id, true);
		invalidateCachedPrefix(`playlist:${id}`);
		void load(id);
	}

	function openSort(e: MouseEvent) {
		sortAnchor = anchorMenu(e, { align: 'right' });
		sortOpen = true;
	}


	async function load(pid: string) {
		// A sort YouTube keeps is read back off the response below; this store only holds the ones
		// it cannot (see `rememberSort`), so an entry here means "ask for exactly this".
		const saved = readSort(pid);
		sort = saved?.sort ?? 'default';
		desc = saved?.desc ?? false;
		const key = cacheKey(pid, saved && sort, desc);
		loadedKey = key;
		const hit = api.isLocalPlaylist(pid) ? getCached<PlaylistPage>(key) : undefined;
		confirmingDelete = false;
		editing = false;
		expanded = false;
		sortOpen = false;
		query = '';
		applied = '';
		searchOpened = false;
		scrollingToEnd = false;
		clearTimeout(filterTimer);
		// A page that failed on the last playlist would otherwise keep this one's retry state
		// showing, and block the filter's own walk (`loadAll` bails while it's set).
		moreError = false;
		if (hit) {
			pl = hit;
			if (!saved) sort = hit.sortMenu?.selected ?? 'default';
			bgImage = pickCover(hit.items);
			loading = false;
		} else {
			loading = true;
			pl = null;
			bgImage = null;
		}
		error = null;
		const [askedSort, askedDesc] = [sort, desc];
		try {
			// Nothing saved means asking for no order at all: what comes back is the order the
			// account already has this list in, which is the one YouTube Music would show.
			const fresh = await api.getPlaylist(pid, saved ? fetchSort(sort) : undefined, desc);
			// Superseded by navigation, or by a sort picked off the cached rows while this was in
			// the air — either way `fetchSorted` owns the page now, so drop this response.
			if (pid !== id || sort !== askedSort || desc !== askedDesc) return;
			// A matching first page and track count cannot validate the rest of the playlist.
			// Always replace old continuations with the real chain from this fresh response.
			pl = fresh;
			if (!saved) sort = fresh.sortMenu?.selected ?? 'default';
			bgImage = pickCover(fresh.items);
			putCached(key, fresh);
			if (isMetadataSort(sort) && fresh.continuation) void loadAll();
		} catch (e) {
			if (pid !== id) return;
			if (!hit) error = String(e);
		} finally {
			if (pid === id) loading = false;
		}
	}

	// Reload whenever the route param changes (playlist → playlist navigation), and *only* then.
	// untrack: `load` both reads and writes `sort`/`desc` — it adopts the order YouTube has the list
	// in — so tracking them would make every finished load re-run this effect and fetch the playlist
	// again, forever, on any list not sitting on Default.
	$effect(() => {
		const pid = id;
		if (pid) untrack(() => load(pid));
	});

	// Songs added to THIS playlist via the picker (e.g. from the queue) appear immediately.
	// Epoch-guarded so an add is applied once; adds to other playlists are just marked seen.
	let seenAddEpoch = lastPlaylistAdd.epoch;
	$effect(() => {
		if (lastPlaylistAdd.epoch === seenAddEpoch) return;
		seenAddEpoch = lastPlaylistAdd.epoch;
		if (!pl || lastPlaylistAdd.playlistId !== id) return;
		// Stamped now, as the playlist itself stamps it, so Date added fills in at once. A song
		// picked off another playlist would otherwise bring that one's date along.
		const added_at = Math.floor(Date.now() / 1000);
		const songs = lastPlaylistAdd.songs.map((s) => ({ ...s, added_at }));
		pl = { ...pl, items: [...pl.items, ...songs] };
		cacheCurrent();
		fillSetVideoIds();
	});

	// Removed from THIS playlist somewhere else (the player's track menu, on a song playing out of
	// it): drop the row here too. Same epoch guard as the add above.
	let seenRemoveEpoch = lastPlaylistRemove.epoch;
	$effect(() => {
		if (lastPlaylistRemove.epoch === seenRemoveEpoch) return;
		seenRemoveEpoch = lastPlaylistRemove.epoch;
		if (!pl || lastPlaylistRemove.playlistId !== id) return;
		const gone = lastPlaylistRemove.setVideoId;
		pl = { ...pl, items: pl.items.filter((t) => t.set_video_id !== gone) };
		cacheCurrent();
	});

	// A suggestion (#395) joins the list the moment it is picked, and leaves again if YouTube
	// refuses it. Answers whether it is in the playlist, so the shelf knows whether to take it back.
	async function addSuggestion(song: SongItem): Promise<boolean> {
		if (!pl) return false;
		const pid = id;
		const row: SongItem = { ...song, set_video_id: undefined };
		// Picked from the dock with pages still to come, the foot of the list isn't loaded: appended
		// here the row would sit mid-list, then come again with the last page. It arrives with that.
		if (!pl.continuation) {
			pl = { ...pl, items: [...pl.items, row] };
			cacheCurrent();
		}
		const drop = () => {
			if (pid !== id || !pl) return;
			pl = { ...pl, items: pl.items.filter((t) => t !== row) };
			cacheCurrent();
		};
		try {
			const added = await api.addToPlaylist(pid, song.video_id);
			noteSavedIn(pid, [song.video_id]);
			if (!added) {
				// Already in it (added elsewhere since the page loaded): the optimistic row would be
				// a second copy, and the suggestion is spent either way.
				drop();
				toast(t('toasts.already_in', { playlist: pl?.title ?? '' }));
				return true;
			}
			bumpLibraryTrackCount(pid, 1);
			if (pid === id) fillSetVideoIds();
			return true;
		} catch (e) {
			drop();
			toast.error(
				e === api.PLAYLIST_NOT_EDITABLE
					? t('toasts.playlist_not_editable', { playlist: pl?.title ?? '' })
					: String(e)
			);
			return false;
		}
	}

	// One refetch loop at a time: picking five suggestions in a row would otherwise start five, each
	// re-reading page 1 up to three times. A row added while one runs is caught by its next pass, or
	// by the pass queued here.
	let filling = false;
	let fillQueued = false;
	async function fillSetVideoIds() {
		if (filling) {
			fillQueued = true;
			return;
		}
		filling = true;
		try {
			do {
				fillQueued = false;
				await fillPass();
			} while (fillQueued);
		} finally {
			filling = false;
		}
	}

	// Optimistic rows lack set_video_id, so "Remove from playlist" is hidden on them. Refetch and
	// patch the real ids into place (merge, not replace — keeps loadMore pages and any row YouTube
	// hasn't reflected yet). Retries because the add is eventually-consistent on YouTube's side.
	async function fillPass() {
		if (isLiked) return;
		const pid = id;
		for (const delay of [0, 2000, 4000]) {
			if (delay) await new Promise((r) => setTimeout(r, delay));
			if (pid !== id || !pl) return;
			try {
				// Same order the rows on screen are in, so the two lists line up row for row.
				const fresh = await api.getPlaylist(pid, fetchSort(sort), desc);
				if (pid !== id || !pl) return;
				const used = new Set(pl.items.map((t) => t.set_video_id).filter(Boolean));
				pl = {
					...pl,
					subtitle: fresh.subtitle, // header track count catches up too
					items: pl.items.map((t) => {
						if (t.set_video_id) return t;
						const match = fresh.items.find(
							(f) => f.video_id === t.video_id && f.set_video_id && !used.has(f.set_video_id)
						);
						if (!match) return t;
						used.add(match.set_video_id);
						return { ...t, set_video_id: match.set_video_id };
					})
				};
				cacheCurrent();
				if (pl.items.every((t) => t.set_video_id)) return;
			} catch {
				/* retry on the next pass */
			}
		}
	}

	// Keep the page cache in step with optimistic mutations so a revisit within the TTL never
	// resurrects pre-mutation data (the optimistic-UI contract). context: plans/007.
	function cacheCurrent() {
		if (pl && loadedKey) putCached(loadedKey, pl);
	}

	// Same, for a write that removed rows: the entries for every *other* order this playlist was
	// fetched in still hold them, and `fetchSorted` serves a hit without revalidating, so changing
	// the sort would bring the removed tracks back.
	function cacheAfterRemoval() {
		invalidateCachedPrefix(`playlist:${id}`);
		cacheCurrent();
	}

	// One page at a time, shared: the end-of-window trigger and the "load the rest before playing"
	// walk both go through here, so they can never fire overlapping requests for the same token.
	// Always follow actual continuation tokens, as the official account order does.
	function loadMore(_total?: number): Promise<void> {
		inflight ??= fetchPage().finally(() => (inflight = null));
		return inflight;
	}

	async function fetchPage() {
		const token = pl?.continuation;
		if (!token) return;
		loadingMore = true;
		moreError = false;
		try {
			const more = await api.getPlaylistMore(token);
			if (pl?.continuation !== token) return; // stale (navigated or mutated mid-flight)
			pl = {
				...pl,
				items: appendPlaylistPage(pl.items, more.items),
				// An empty page would leave the window at the end with nothing to show: that's the end.
				continuation: more.items.length ? more.continuation : undefined
			};
			cacheCurrent();
			// A page handing back the token it was fetched with made no progress. Treated as a failed
			// one (retry button, and a walk reports the playlist partial), or the window, still at
			// the end, would fetch it again for as long as it sat there.
			if (pl.continuation === token) moreError = true;
		} catch {
			// Stop auto-loading and offer a retry: auto-retrying at the end of the list would spin.
			moreError = true;
		} finally {
			loadingMore = false;
		}
	}

	// Only the rows around the viewport are rendered; the rest are two padded boxes (`rows.ts`).
	// A Liked Songs list runs to five figures, and `content-visibility` spares the layout and the
	// paint but not the DOM node, the style or the component.
	const sc = rowScroller();
	// The header scrolls away with the rows, so the window is measured from where row 0 sits
	// rather than from the top of the scroller.
	const win = $derived(
		rowWindow(sc.scrollTop - sc.offsetPx, sc.viewportPx, shown.length, sc.rowPx)
	);

	let scrollerEl = $state<HTMLElement | null>(null);
	let scrollingToEnd = $state(false);

	// Pull the rest of the playlist in before scrolling, so the end of the whole list is reached
	// rather than just the rows mounted so far. The button pulses, disabled, while the walk runs.
	async function scrollToEnd() {
		if (!pl?.items.length || scrollingToEnd || !scrollerEl) return;
		const pid = id;
		scrollingToEnd = true;
		try {
			if (pl?.continuation) {
				await loadAll();
			}
			await tick();
			if (pid !== id || !scrollerEl?.isConnected) return;
			scrollerEl.scrollTop = scrollerEl.scrollHeight;
		} finally {
			if (pid === id) scrollingToEnd = false;
		}
	}

	// Back from an artist page lands where you left the list (#366). Kit hands the offset over once
	// the page has mounted, when a cache miss is still loading and has no scroller yet, so it waits
	// for one; the settle loop then rides out the rows filling in.
	let restoreY = $state<number | null>(null);
	export const snapshot = {
		capture: () => scrollerEl?.scrollTop,
		restore: (y: unknown) => {
			if (typeof y === 'number') restoreY = y;
		}
	};
	$effect(() => {
		if (!scrollerEl || restoreY === null) return;
		restoreTo(scrollerEl, restoreY);
		restoreY = null;
	});

	// Resolve against the visible order, including tracks beyond the first virtual window.
	const targetTrack = $derived(page.url.searchParams.get('track'));
	let pendingTrack = $state<string | null>(null);
	let highlighted = $state(-1);
	$effect(() => {
		id;
		pendingTrack = targetTrack;
		highlighted = -1;
	});
	$effect(() => {
		const el = scrollerEl;
		if (!el || !pendingTrack || loading || resorting || !sc.viewportPx || !sc.rowPx) return;
		const row = shown.findIndex(item => item.video_id === pendingTrack);
		if (row < 0) {
			if (pl?.continuation && !loadingMore && !moreError) untrack(() => void loadMore());
			return;
		}
		const top = sc.offsetPx + row * sc.rowPx - (el.clientHeight - sc.rowPx) / 2;
		const frame = requestAnimationFrame(() => {
			el.scrollTop = Math.max(0, top);
			highlighted = row;
			pendingTrack = null;
		});
		return () => cancelAnimationFrame(frame);
	});
	$effect(() => {
		if (highlighted < 0) return;
		const timer = setTimeout(() => { highlighted = -1; }, 2400);
		return () => clearTimeout(timer);
	});

	// The playing track's row, and the queue's pill back to it while it is off screen (#366).
	// Arithmetic on what the windowing already tracks, so it costs no layout read.
	// ponytail: the first row holding the track, so a playlist with it twice jumps to the first.
	const playingRow = $derived(nowId ? shown.findIndex((s) => s.video_id === nowId) : -1);
	const playingY = $derived(sc.offsetPx + playingRow * sc.rowPx);
	const away = $derived(
		playingRow >= 0 &&
			sc.viewportPx > 0 &&
			(playingY + sc.rowPx <= sc.scrollTop || playingY >= sc.scrollTop + sc.viewportPx)
	);
	const reducedMotion = new MediaQuery('(prefers-reduced-motion: reduce)');

	// Centred, so the songs coming up show under it. Smooth across thousands of rows would mount
	// every window on the way, so a long trip lands a screen short first, as the queue does.
	function toPlaying() {
		const el = scrollerEl;
		if (!el || playingRow < 0) return;
		const top = playingY - (el.clientHeight - sc.rowPx) / 2;
		if (reducedMotion.current) {
			el.scrollTop = top;
			return;
		}
		const gap = el.scrollTop - top;
		if (Math.abs(gap) > 2 * el.clientHeight) el.scrollTop = top + Math.sign(gap) * el.clientHeight;
		el.scrollTo({ top, behavior: 'smooth' });
	}

	// The next page once the window reaches the last rows that have arrived. The window already
	// overscans past the viewport, so the fetch starts while those rows are still below it. This
	// was an IntersectionObserver on a sentinel under the rows, which never fired for a reporter
	// at 125% whose list stopped scrolling with the sentinel just outside the visible box (#652);
	// the window is worked out from the scroller's own scrollTop, so it reaches the end whenever
	// the scroller does. A failed page stays failed until the retry button: re-fetching on every
	// scroll would spin.
	$effect(() => {
		if (pl?.continuation && !moreError && !inflight && win.end >= shown.length)
			untrack(() => loadMore());
	});

	// A filter can only match rows that have arrived, so it walks every page in up front rather than
	// one per approach to the end. Same walk a sort needs, for the same
	// reason: the search has to cover the whole playlist, not the pages scrolled so far. The flag
	// keeps one walk running rather than starting a fresh one on every page it lands.
	//
	// Keyed on the playlist id rather than a bare boolean because this component is reused across
	// playlist-to-playlist navigation (that's why `load` above is itself driven by an `$effect` on
	// `id`, not a fresh mount). A walk started on playlist A can still be in flight when you
	// navigate to B and filter there; a plain `walking` flag would still read true from A, block
	// B's walk from ever starting, and then A's `finally` would clear a flag B never got to set,
	// so B's filter would search only whatever it happened to have loaded and could wrongly show
	// "No tracks match" with real matches still unfetched. Comparing against the current `id`
	// means a different playlist is never blocked by someone else's walk, and capturing the id a
	// walk started for (`pid`) into its own `finally` means a stale walk can only ever clear its
	// own marker, never a fresher walk's.
	let walkingFor: string | null = null;
	// The continuation a walk gave up on. `loadAll` stops when a page comes back on the same token,
	// but the page it just appended re-runs this effect, and without this the walk would restart,
	// re-fetch that page and append it again for as long as the filter or the pending selection
	// holds. Tokens belong to one playlist, so navigating away needs no reset, and a successful
	// Retry moves the token on and lets the walk continue.
	let stalledAt: string | null = null;
	$effect(() => {
		// Recover selected occurrences in the new server order before enabling bulk actions.
		if ((!filtering && !searchOpened && !selection.pending) || !pl?.continuation || walkingFor === id || moreError) return;
		if (stalledAt === pl.continuation) return;
		const pid = id;
		walkingFor = pid;
		loadAll().then((done) => {
			stalledAt = done ? null : (pl?.continuation ?? null);
			if (walkingFor === pid) walkingFor = null;
		});
	});

	// This playlist as a card, for the sidebar's last-played sort and the Shortcuts grid.
	// Saving goes through the shared path (local row, plus the account write when signed in), so a
	// playlist saved here is in the library everywhere and not only until the next sync. Removal
	// stays local: undoing YouTube's own copy is what `inAccount` hides this row for.
	async function saveToLibrary() {
		if (savedHere) {
			toggleSaved(asItem());
			toast.success(t('library.removed_from_library'));
			return;
		}
		try {
			const result = await addToLibrary(asItem());
			toast.success(
				result === 'already' ? t('toasts.already_in_library') : t('library.saved_to_library')
			);
		} catch (e) {
			toast.error(String(e));
		}
	}

	async function unsaveFromLibrary() {
		try {
			await removeFromLibrary(asItem());
			toast.success(t('library.removed_from_library'));
		} catch (e) {
			toast.error(String(e));
		}
	}

	const asItem = (): BrowseItem => ({
		kind: 'playlist',
		id,
		title: pl?.title ?? t('common.playlist_singular'),
		subtitle,
		// On Repeat stays artwork-free wherever it's rendered (shortcuts, recents) so it always
		// draws its icon rather than one of its songs' covers.
		thumbnail: isOnRepeat ? undefined : (pl?.cover ?? pl?.thumbnail ?? bgImage ?? undefined)
	});

	// `sourceId` points autoplay at that playlist's radio. On Repeat has no YouTube id, so pass
	// none and let autoplay seed off the last video instead. The queue is the whole playlist, not
	// the pages scrolled so far, but waiting for it here is what made long playlists take forever
	// to start: YouTube hands out tracks 100 at a time and the tokens are chained, so the backend
	// takes the token and walks the rest into the queue while page 1 is already playing.
	//
	// A YouTube sort keeps the token: the pages behind it continue that same order, so the backend
	// walking them is exactly right. The two orders it cannot produce (our play counts, a reversed
	// manual order) do drop it, because there the token would walk YouTube's order in behind a
	// queue sorted here; `ready()` has walked those pages into `pl.items` instead. The queue is a
	// snapshot either way, so a later sort change never touches one that is already playing.
	//
	// A filter narrows which rows are on screen but never what gets queued: it finds a track, it
	// doesn't decide what plays after it, so playing a match leaves the same queue behind as
	// scrolling to that row would.
	async function playAll(start: number | null) {
		if (!pl) return;
		const pid = id;
		// Resolve the clicked row to a track first: awaiting the walk can grow and re-sort the list
		// under it, which would leave the index pointing at a different song.
		const pick = start === null ? null : shown[start];
		const whole = await ready();
		// Navigating while that walk ran would otherwise play the playlist you left for.
		if (!pl || pid !== id) return;
		if (!whole) warnPartial('queued');
		const items = sortedItems;
		const at = pick ? items.indexOf(pick) : -1;
		playFrom(
			asItem(),
			items,
			at >= 0 ? at : null,
			isOnRepeat ? undefined : id,
			undefined,
			sorting ? undefined : pl.continuation
		);
	}

	// Random cover from the songs, picked once per load so it stays stable while browsing
	// (loadMore appends tracks without changing it).
	function pickCover(items: SongItem[]): string | null {
		const withThumb = items.filter((t) => t.thumbnail);
		if (!withThumb.length) return null;
		const url = withThumb[Math.floor(Math.random() * withThumb.length)].thumbnail!;
		return hiRes(url);
	}

	// List thumbnails come at a small size; YouTube/Google encode the size in the URL, so bump it
	// for a crisp full-width backdrop.
	function hiRes(url: string): string {
		return url.replace(/=w\d+-h\d+/, '=w1200-h1200').replace(/=s\d+/, '=s1200');
	}

	// Same deal as `playAll` for a long playlist: the loaded pages go in now and the token hands
	// the rest to the backend to walk in behind them.
	// A "Play next" block stays capped at the loaded tracks either way (see `enqueue`), so only
	// "Add to queue" is worth waiting on the rest of the playlist for.
	async function queue(next: boolean) {
		if (!pl?.items.length) return;
		const pid = id;
		const whole = next || (await ready());
		if (!pl || pid !== id) return;
		if (!whole) warnPartial('added');
		enqueue(sortedItems, next, pl.title, sorting ? undefined : pl.continuation);
	}

	// Copying a playlist means all of it, not the pages scrolled so far, and nothing walks the rest
	// for us here: the queue gets a continuation token the backend follows, an add has no such
	// thing. So pull the pages in first and keep the menu row disabled while that runs.
	let copying = $state(false);
	async function saveToPlaylist() {
		if (!pl?.items.length || copying) return;
		const pid = id;
		copying = true;
		let whole: boolean;
		try {
			whole = await loadAll();
		} finally {
			copying = false;
		}
		if (!pl || pid !== id) return;
		if (!whole) warnPartial('added');
		menuOpen = false;
		openAddManyToPlaylist(sortedItems);
	}

	// What the queue is told it plays from: On Repeat is local, so it has no YouTube id to name.
	const sourceId = $derived(isOnRepeat ? undefined : id);
	// The header's shuffle lights while the queue plays this playlist shuffled: the sidebar's #646
	// rule for "playing from" (not once autoplay has moved past its end), plus the shuffle flag, so
	// turning shuffle off in the player bar puts it out too.
	const shuffleMode = $derived(shuffleModeFor(sourceId));
	const shuffling = $derived(shuffleMode === 'on' || shuffleMode === 'dynamic');
	// Dynamic shuffle draws on the playlist's YouTube radio: a playlist on this machine has none,
	// and a mix is all suggestions already (`dynamic_allowed` in state.rs).
	const dynamicOffered = $derived(!!sourceId && !api.isLocalPlaylist(id) && !api.isMixId(id));

	// Untouched by the sort: the backend shuffles the whole playlist (continuation pages included),
	// so what order it was handed is irrelevant.
	function shufflePlay(mode: 'on' | 'dynamic') {
		if (!pl?.items.length) return;
		// Real order + shuffle flag — the backend owns shuffling, so the shuffle toggle can
		// restore the true playlist order and every re-shuffle is fresh. It also mixes each page
		// it walks into the unplayed tail, so this stays a shuffle of the whole playlist rather
		// than of the pages that happen to be loaded.
		if (dynamicOffered) shuffleFrom(mode, asItem(), pl.items, sourceId, pl.continuation);
		// No menu here, so the button keeps meaning "shuffle this from the top", playing or not.
		else playFrom(asItem(), pl.items, null, sourceId, true, pl.continuation);
	}

	function openMenu(e: MouseEvent) {
		anchor = anchorMenu(e);
		menuOpen = true;
	}
	function run(action: () => void) {
		menuOpen = false;
		action();
	}

	// The dialog hands over what it changed (and hands the old values back if YouTube refused it),
	// so the page never waits on a refetch to show an edit. The sidebar/Library row follows.
	function applyEdit(patch: {
		title?: string;
		description?: string;
		privacy?: string;
		collaborative?: boolean;
		cover?: string;
		thumbnail?: string;
	}) {
		if (!pl) return;
		// Pinned while it's known: turning collaboration off would otherwise drop `editable`, and
		// with it the dialog this patch came from.
		pl = { ...pl, ...patch, ...(editable ? { owned: true } : {}) };
		cacheCurrent();
		if ('title' in patch || 'cover' in patch || 'thumbnail' in patch) {
			// A row has to keep a name: a page whose header never gave us a title would otherwise
			// blank the sidebar entry on a cover change.
			patchLibraryPlaylist(id, {
				...(pl.title ? { title: pl.title } : {}),
				thumbnail: pl.cover ?? pl.thumbnail
			});
		}
		if ('collaborative' in patch) void rereadRows();
	}

	// Collaboration changes what the rows themselves carry (who added each one, which ones this
	// account may remove), and only YouTube knows that, so page 1 is read again. Not `load`: that
	// closes the dialog the switch sits in, and keeps the rows on screen when page 1 looks the same.
	async function rereadRows() {
		const [pid, askedSort, askedDesc, key] = [id, sort, desc, loadedKey];
		try {
			const fresh = await api.getPlaylist(pid, readSort(pid) ? fetchSort(sort) : undefined, desc);
			// A sort picked meanwhile has put its own rows up (`fetchSorted`); these are the old order.
			if (pid !== id || sort !== askedSort || desc !== askedDesc || loadedKey !== key || !pl) return;
			pl = { ...fresh, ...(editable ? { owned: true } : {}) };
			// Every other order cached for it still holds the old rows.
			invalidateCachedPrefix(`playlist:${pid}`);
			cacheCurrent();
		} catch {
			// The switch itself went through; the rows catch up on the next visit.
		}
	}

	// The liked-music auto-playlist can't be edited like a normal one — removing = un-liking.
	async function removeTrack(track: SongItem) {
		if (!pl || moving) return;
		if (!isLiked && !track.set_video_id) return;
		const prev = pl.items;
		// Reassign `pl` (not mutate `pl.items`) so the list re-renders immediately. Match by the
		// per-instance setVideoId on normal playlists (duplicates), by videoId on liked music.
		const kept = pl.items.filter((t) =>
			isLiked ? t.video_id !== track.video_id : t.set_video_id !== track.set_video_id
		);
		pl = { ...pl, items: kept };
		try {
			if (isLiked) {
				// Through the shared path, not `api.rate`: an unlike is a rating write wherever it
				// is spelled as a removal, and the override, the player bar and the index all have
				// to follow it.
				await setRating(track, 'indifferent');
				toast.success(t('toasts.removed_from_liked'));
			} else {
				await api.removeFromPlaylist(id, track.video_id, track.set_video_id!);
				bumpLibraryTrackCount(id, -1);
				noteUnsavedFrom(id, track.video_id);
				toast.success(t('toasts.removed_from_playlist'));
			}
			cacheAfterRemoval();
		} catch (e) {
			pl = { ...pl, items: prev }; // revert
			cacheCurrent();
			toast.error(String(e));
		}
	}

	/** The bulk bar's Remove. One request for a normal playlist; Liked Music has only per-song
	 *  unrate, so that one loops and keeps whichever rows failed. */
	async function removeSelected(tracks: SongItem[]) {
		if (!pl || moving) return;
		const targets = tracks.filter((t) => isLiked || t.set_video_id);
		if (!targets.length) return;
		const prev = pl.items;
		const idOf = (row: SongItem) => (isLiked ? row.video_id : row.set_video_id) ?? '';
		const gone = new Set(targets.map(idOf));
		const failed = new Set<string>();
		let lastError: unknown;
		pl = { ...pl, items: prev.filter((row) => !gone.has(idOf(row))) };
		try {
			if (isLiked) {
				for (const row of targets) {
					try {
						await setRating(row, 'indifferent');
					} catch (e) {
						lastError = e;
						failed.add(idOf(row));
					}
				}
				if (failed.size === targets.length) throw lastError;
				if (failed.size) toast.error(String(lastError));
				else toast.success(t('toasts.removed_from_liked'));
			} else {
				await api.removeManyFromPlaylist(
					id,
					targets.map((s) => [s.video_id, s.set_video_id!] as [string, string])
				);
				bumpLibraryTrackCount(id, -targets.length);
				for (const s of targets) noteUnsavedFrom(id, s.video_id);
				toast.success(t('toasts.removed_from_playlist'));
			}
			// A partial liked-music removal puts the rows that survived back where they were.
			if (failed.size)
				pl = { ...pl, items: prev.filter((row) => !gone.has(idOf(row)) || failed.has(idOf(row))) };
			cacheAfterRemoval();
			selection.clear();
		} catch (e) {
			pl = { ...pl, items: prev }; // revert
			cacheCurrent();
			toast.error(String(e));
		}
	}

	// The dialog stays up until the delete lands: a YouTube playlist is a round trip, and the page
	// should not look deleted while it might still come back with an error.
	async function deleteThisPlaylist() {
		if (deleting) return;
		deleting = true;
		try {
			await api.deletePlaylist(id);
			invalidateCachedPrefix(`playlist:${id}`);
			forgetPlaylist(id);
			toast.success(t('toasts.playlist_deleted'));
			goto('/library');
		} catch (e) {
			toast.error(String(e));
		} finally {
			deleting = false;
			confirmingDelete = false;
		}
	}
</script>

<!-- relative: the Now playing pill floats over the bottom of the scroller. -->
<div class="relative flex h-full flex-col">
	{#if moveFailure}
		<div role="alert" class="m-2 flex shrink-0 items-start justify-between gap-3 rounded-lg border border-destructive/50 p-3 text-sm">
			<span>{moveFailure}</span>
			<button class="shrink-0 underline" onclick={() => moveFailure = ''}>{t('common.close')}</button>
		</div>
	{/if}
	{#if moving}<p role="status" class="shrink-0 px-3 py-1 text-sm text-muted-foreground">{t('selection.move_saving')}</p>{/if}

	{#if loading}
		<div class="flex flex-1 items-center justify-center"><LimusicLoader /></div>
	{:else if error}
		<div class="p-6"><ErrorState message={error} onRetry={() => load(id)} /></div>
	{:else if pl}
		<!-- One scroller for the whole page: the header scrolls away above the rows, same as the
		     album page. `pb-12` is the Now playing pill's height plus its offset, so at the end of
		     the list it covers no row (#380 on the queue). -->
		<div
			bind:this={scrollerEl}
			class="content-in min-h-0 flex-1 overflow-y-auto pb-12"
			{@attach sc.attach}
			{@attach (node) => playlistGesture(node, armRow)}
		>
			<div class="relative flex min-h-[38vh] shrink-0 items-end gap-6 overflow-hidden p-6">
				<!-- The backdrop and its fade share one layer (`art-wash` on the wrapper): see HomeHero. -->
				<div class="art-wash pointer-events-none absolute inset-0 overflow-hidden">
					{#if backdrop}
						<img
							src={backdrop}
							alt=""
							class="absolute inset-0 h-full w-full object-cover object-center"
							class:scale-110={appearance.blurPlaylistHeader}
							style:filter={appearance.blurPlaylistHeader ? 'blur(24px)' : undefined}
						/>
					{/if}
					<!-- Fade the cover into the page so the text stays readable: solid at the bottom and on the
					     left (behind the title), the image itself visible toward the top-right. -->
					<div
						class="absolute inset-0 bg-gradient-to-t from-background via-background/60 to-background/20"
					></div>
					<div class="absolute inset-0 bg-gradient-to-r from-background via-background/50 to-transparent"></div>
				</div>
				{#if isOnRepeat}
					<div
						class="relative flex h-40 w-40 items-center justify-center rounded-xl bg-primary/10 text-primary shadow-lg"
					>
						<HugeiconsIcon icon={ListRestartIcon} class="h-20 w-20" />
					</div>
				{:else if art}
					<img src={art} alt="" class="relative h-40 w-40 rounded-xl object-cover shadow-lg" />
				{:else}
					<div class="relative h-40 w-40 rounded-xl bg-muted"></div>
				{/if}
				<div class="relative min-w-0 flex-1">
					<div class="flex items-center gap-2 text-xs font-medium uppercase text-muted-foreground">
						{t('common.playlist_singular')}
						{#if isLocalList}
							<span
								class="flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-primary"
								title={t('library.on_this_device_tooltip')}
							>
								<HugeiconsIcon icon={ComputerIcon} class="h-3 w-3" />
								{t('library.on_this_device')}
							</span>
						{/if}
						{#if pl.collaborative}
							<span
								class="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-primary"
								title={t('library.collab_tooltip')}>{t('library.collab')}</span
							>
						{/if}
						{#if spotify && (pl.owned || isLocalList)}
							<button
								class="flex cursor-pointer items-center gap-1.5 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-primary transition-colors hover:bg-primary/25 disabled:cursor-default disabled:opacity-60"
								title={t('import.update_tooltip')}
								disabled={updatingFromSpotify || moving || spotifyBusy}
								onclick={() => updateFromSpotify(id)}
							>
								<HugeiconsIcon icon={SpotifyIcon} class="h-3 w-3" />
								<span>{t(spotify.addOnly ? 'import.append_only' : 'import.from_spotify')}</span>
								<span class="opacity-70">{updatingFromSpotify ? t('import.updating') : t('import.update')}</span>
							</button>
						{/if}
					</div>
					<h1 class="mt-1 font-heading text-4xl font-bold tracking-tight drop-shadow-lg">
						{pl.title ?? t('common.playlist_singular')}
					</h1>
					{#if subtitle}<p class="mt-2 text-sm text-muted-foreground">{subtitle}</p>{/if}
					{#if pl.description}
						<!-- Two lines, then More/Less, same as the album page. -->
						<div class="mt-2 max-w-2xl">
							<p class="whitespace-pre-line text-sm text-foreground/80 {expanded ? '' : 'line-clamp-2'}">
								{pl.description}
							</p>
							{#if longDescription}
								<button
									class="mt-1 cursor-pointer text-xs font-semibold uppercase text-muted-foreground hover:text-foreground"
									onclick={() => (expanded = !expanded)}
								>
									{expanded ? t('common.less') : t('common.more')}
								</button>
							{/if}
						</div>
					{/if}
					<div class="mt-4 flex flex-wrap items-center justify-between gap-2">
						<div class="flex items-center gap-2">
							<Button
								class="gap-2"
								onclick={() => playAll(null)}
								disabled={!pl.items.length || preparing || resorting}
							>
								<HugeiconsIcon icon={PlayIcon} class="h-4 w-4" />
								{preparing || resorting ? t('common.sorting') : t('player.play')}
							</Button>
							<!-- #416. Not held by a sort like Play: the backend shuffles the real order. The
							     icons sit edge to edge as one group, set apart from Play by the row's gap.
							     Opens the Shuffle / Dynamic shuffle menu where dynamic is on offer. -->
							<ShuffleMenu
								dynamic={dynamicOffered}
								active={shuffleMode}
								onpick={shufflePlay}
								label={t('player.shuffle_play')}
								disabled={!pl.items.length}
								class={cn(
									buttonVariants({ variant: 'ghost', size: 'icon' }),
									shuffling
										? 'bg-primary/15 text-primary hover:bg-primary/25 hover:text-primary dark:hover:bg-primary/25'
										: 'text-muted-foreground'
								)}
							>
								<ShuffleMark dynamic={shuffleMode === 'dynamic'} class="h-5 w-5" />
							</ShuffleMenu>
							<Button
								variant="ghost"
								size="icon"
								class="-ml-2 text-muted-foreground"
								aria-label={t('a11y.playlist_options')}
								onclick={openMenu}
							>
								<HugeiconsIcon icon={MoreVerticalIcon} class="h-5 w-5" />
							</Button>
							<TrackSelectButton
								{selection}
								class="-ml-2 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition hover:bg-muted hover:text-foreground"
							/>
						</div>
						<!-- Pushed to the far end of the header, away from the play controls. At the narrowest window a
						     long sort label (another language, "Newest first") would clip it, so the row wraps and
						     this keeps to the right on its own line. -->
						<div class="ml-auto flex items-center">
							<Button
								variant="ghost"
								size="sm"
								class="gap-2 {sort === 'default' ? 'text-muted-foreground' : ''}"
								onclick={openSort}
								disabled={!pl.items.length}
							>
								<HugeiconsIcon icon={Sorting01Icon} class="h-4 w-4" />
								{sortLabel}
							</Button>
							<Button
								variant="ghost"
								size="icon-sm"
								class={desc ? '' : 'text-muted-foreground'}
								aria-label={t('sort.direction', { dir: desc ? t('sort.descending') : t('sort.ascending') })}
								onclick={toggleDesc}
								disabled={!pl.items.length}
							>
								<HugeiconsIcon icon={ArrowUpDownIcon} class="h-4 w-4" />
							</Button>
							<Button
								variant="ghost"
								size="icon-sm"
								class="text-muted-foreground"
								aria-label={t('player.scroll_to_end')}
								title={t('player.scroll_to_end')}
								onclick={scrollToEnd}
								disabled={scrollingToEnd || !pl.items.length}
							>
								<HugeiconsIcon
									icon={ArrowDownBigIcon}
									class="h-4 w-4 {scrollingToEnd ? 'animate-pulse' : ''}"
								/>
							</Button>
						</div>
					</div>
				</div>
				<div class="absolute right-6 top-6">
					<TrackFilter
						bind:value={query}
						placeholder={t('common.search_this_playlist')}
						onfocus={() => (searchOpened = true)}
					/>
				</div>
			</div>
			<TrackSelectionBar
				{selection}
				from={pl.title}
				onRemove={!moving && (isLiked || editable) ? removeSelected : undefined}
			>
				{#snippet extraActions()}
					{#if selection.count && canReorder}
						{#if pl?.continuation}
							<Button size="sm" variant="outline" disabled={moving || preparingMove}
								onclick={prepareGroupMove}>{t('selection.move_load_all')}</Button>
						{:else}
							<div class="flex flex-wrap items-center justify-center gap-2">
								<input type="number" min="1" max={Math.max(1, shown.length - selection.count + 1)}
									bind:value={movePosition} disabled={moving || preparingMove}
									aria-label={t('selection.move_position')}
									class="w-24 rounded-md border bg-background px-2 py-1 text-sm"
									onkeydown={(e) => { if (e.key === ' ') e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); moveToPosition(); } }} />
								<Button size="sm" variant="outline" disabled={moving || preparingMove || selection.pending > 0}
									onclick={moveToPosition}>{moving ? t('selection.move_saving') : t('selection.move_position')}</Button>
							</div>
							<p class="text-center text-xs text-muted-foreground">{t('selection.move_hint')}</p>
						{/if}
					{/if}
				{/snippet}
			</TrackSelectionBar>
			<div
				class="p-4 transition-opacity {resorting ? 'opacity-50' : ''}"
				aria-busy={resorting}
			>
				{#if shown.length}
					<!-- Its width decides which columns fit (`fitColumns`). -->
					<div bind:clientWidth={listPx}>
						<TrackColumns available={availCols} columns={cols} selecting={selection.active} />
						<!-- The padding stands in for the rows outside the window, so the scrollbar is the
						     length of the whole playlist even though only ~30 rows exist.
						     data-rows: what the scroller measures row 0's position from. -->
						<div data-rows style="padding-top:{win.padTop}px;padding-bottom:{win.padBottom}px">
							{#each shown.slice(win.start, win.end) as item, i (JSON.stringify([item.video_id, win.start + i]))}
								{@const n = win.start + i}
								<!-- data-row: what the scroller measures a row's real height from. -->
								<div
									role="listitem"
									class="relative {highlighted === n ? 'bg-primary/25 ring-2 ring-inset ring-primary' : ''} {rowDraggable(n) ? 'select-none' : ''} {dragFrom === n || (item.set_video_id && dragIds.has(item.set_video_id)) ? 'opacity-40' : ''}"
									data-playlist-index={n}
									draggable={!selection.active && rowDraggable(n)}
									data-row
								>
									{#if dropAt === n}
										<div
											class="pointer-events-none absolute inset-x-2 top-0 z-10 h-0.5 rounded-full bg-primary"
										></div>
									{:else if dropAt === n + 1 && n === shown.length - 1}
										<div
											class="pointer-events-none absolute inset-x-2 bottom-0 z-10 h-0.5 rounded-full bg-primary"
										></div>
									{/if}
									<TrackRow
										song={item}
										{selection}
										selectionKey={selection.visibleKeys[n]}
										onReplace={editable && !api.isLocalPlaylist(id) && item.set_video_id ? () => { if (!moving && !preparingMove && !updatingFromSpotify) replacementTarget = item; } : undefined}
										reorderable={rowDraggable(n)}
										copyOnlyDrag={!canReorder || !item.set_video_id}
										externalGesture={true}
										index={n}
										columns={cols}
										active={item.video_id === nowId}
										onplay={() => playAll(n)}
										onAdd={() => openAddToPlaylist(item)}
										onRemove={isLiked || item.set_video_id
											? () => removeTrack(item)
											: undefined}
									/>
								</div>
							{/each}
						</div>
					</div>
				{:else if filtering}
					<p class="p-4 text-sm text-muted-foreground">
						{t('library.no_tracks_match_loading', {
							query: applied.trim(),
							loading: pl.continuation && !moreError ? t('library.still_loading') : ''
						})}
					</p>
				{:else}
					<p class="p-4 text-sm text-muted-foreground">{t('library.empty_playlist')}</p>
					<!-- One of yours, so say how to fill it: the add lives on every song's menu, which is
					     nowhere near this page. -->
					{#if editable}
						<div class="flex flex-wrap items-center gap-3 px-4">
							<p class="text-sm text-muted-foreground">{t('library.empty_playlist_hint')}</p>
							<Button variant="outline" size="sm" class="gap-2" href="/search">
								<HugeiconsIcon icon={Search01Icon} class="h-4 w-4" /> {t('nav.search')}
							</Button>
						</div>
					{/if}
				{/if}
				{#if pl.continuation}
					{#if moreError}
						<div class="p-3 text-center">
							<Button variant="outline" size="sm" onclick={() => loadMore()} disabled={loadingMore}>
								{loadingMore ? t('common.loading') : t('common.try_again')}
							</Button>
						</div>
					{:else}
						<div aria-busy={loadingMore}>
							{#if loadingMore}
								<div class="flex justify-center py-6"><LimusicLoader class="size-10" /></div>
							{/if}
						</div>
					{/if}
				{/if}
			</div>
			<!-- After the last row, so only once every page is in (`inline`; the corner dock reaches it
			     before then), and not under a filter's matches, which it would read as part of. Kept
			     mounted under a filter all the same, so clearing one doesn't fetch a fresh batch. Outside
			     the list's wrapper so a re-sort doesn't dim it. Every playlist of yours on YouTube: one
			     with no shelf of its own gets its radio's. -->
			{#if editable && !isLocalList}
				{#key id}
					<PlaylistSuggestions
						playlistId={id}
						token={pl.suggestions}
						current={() => pl?.items ?? []}
						onadd={addSuggestion}
						inline={!pl.continuation && !filtering}
					/>
				{/key}
			{/if}
		</div>
		<!-- Not while selecting: the selection bar sits in the same spot. -->
		{#if away && !selection.active && appearance.nowPlayingPill}
			<NowPlayingPill above={playingY < sc.scrollTop} onclick={toPlaying} />
		{/if}
	{/if}
</div>

{#if sortOpen}
	<button
		class="fixed inset-0 z-40 cursor-default"
		onclick={() => (sortOpen = false)}
		aria-label={t('a11y.close_menu')}
	></button>
	<div
		class="fixed z-50 min-w-44 animate-in rounded-lg border bg-popover p-1 text-popover-foreground shadow-xl duration-150 fade-in-0 zoom-in-95"
		style={sortAnchor.style}
		{@attach fitMenu(sortAnchor)}
	>
		<RadioGroup.Root
			value={sort}
			onValueChange={(v) => chooseSort(v as SortKey)}
			class="gap-0"
		>
			{#each (pl?.sortMenu || isMetadataSort(sort) ? [...SORTS, ...METADATA_SORTS] : SORTS) as key (key)}
				<label
					class="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/10"
				>
					<RadioGroup.Item value={key} />
					{t(`sort.${key}`)}
				</label>
			{/each}
		</RadioGroup.Root>
		{#if !api.isLocalPlaylist(id)}
			<button class="mt-1 flex w-full items-center gap-2 rounded-md border-t px-2 py-2 text-left text-sm hover:bg-accent/10"
				onclick={restoreAccountOrder}>{t('sort.account_order')}</button>
		{/if}
	</div>
{/if}

{#if menuOpen}
	<button
		class="fixed inset-0 z-40 cursor-default"
		onclick={() => (menuOpen = false)}
		oncontextmenu={(e) => {
			e.preventDefault();
			menuOpen = false;
		}}
		aria-label={t('a11y.close_menu')}
	></button>
	<div
		class="fixed z-50 min-w-52 animate-in rounded-lg border bg-popover p-1 text-popover-foreground shadow-xl duration-150 fade-in-0 zoom-in-95"
		style={anchor.style}
		{@attach fitMenu(anchor)}
	>
		<button
			class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/10"
			onclick={() => run(() => queue(true))}
			disabled={!pl?.items.length}
		>
			<HugeiconsIcon icon={ArrowUpNarrowWideIcon} class="h-4 w-4" /> {t('player.play_next')}
		</button>
		<button
			class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/10"
			onclick={() => run(() => queue(false))}
			disabled={!pl?.items.length}
		>
			<HugeiconsIcon icon={ArrowDownWideNarrowIcon} class="h-4 w-4" /> {t('player.add_to_queue')}
		</button>
		<!-- On Repeat is built from local play counts, and a playlist on this machine is no YouTube
		     playlist either: neither has a radio to seed. -->
		{#if !isOnRepeat && !isLocalList}
			<button
				class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/10"
				onclick={() => run(() => startRadio('playlist', id, pl?.title))}
			>
				<HugeiconsIcon icon={Radio02Icon} class="h-4 w-4" /> {t('player.start_radio')}
			</button>
		{/if}
		<!-- Copies the tracks into another of your playlists. On Repeat is built from local play
		     counts, so there is nothing YouTube would take. -->
		{#if !isOnRepeat}
			<button
				class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/10 disabled:opacity-50"
				onclick={saveToPlaylist}
				disabled={copying || !pl?.items.length}
			>
				<HugeiconsIcon icon={PlayListAddIcon} class="h-4 w-4" /> {t('player.save_to_playlist')}
			</button>
		{/if}
		<button
			class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/10"
			onclick={() => run(() => addPick(asItem()))}
		>
			<HugeiconsIcon icon={DashboardSquare02Icon} class="h-4 w-4" /> {t('player.add_to_shortcuts')}
		</button>
		{#if !isOnRepeat && !isLocalList}
			<button
				class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/10"
				onclick={() => run(() => openShare(asItem()))}
			>
				<HugeiconsIcon icon={Share08Icon} class="h-4 w-4" /> {t('player.share')}
			</button>
		{/if}
		{#if savable}
			<button
				class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/10"
				onclick={() => run(saveToLibrary)}
			>
				<!-- altIcon/showAlt, not a ternary: `icon` is read once at mount. -->
				<HugeiconsIcon
					icon={BookmarkAdd02Icon}
					altIcon={BookmarkMinus02Icon}
					showAlt={savedHere}
					class="h-4 w-4"
				/>
				{savedHere ? t('library.remove_from_library') : t('library.save_to_library')}
			</button>
		{:else if inAccount && !isOnRepeat && !isLiked && !editable}
			{#if ownedByUser(asItem())}
				<div class="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground">
					<HugeiconsIcon icon={BookmarkCheck02Icon} class="h-4 w-4" /> {t('library.in_library')}
				</div>
			{:else}
				<button
					class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/10"
					onclick={() => run(unsaveFromLibrary)}
				>
					<HugeiconsIcon icon={BookmarkMinus02Icon} class="h-4 w-4" />
					{t('library.remove_from_library')}
				</button>
			{/if}
		{/if}
		{#if !isLocalList && !isOnRepeat}
			<button class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/10"
				disabled={moving || repairApplying || updatingFromSpotify} onclick={() => run(() => repairOpen = true)}>
				<HugeiconsIcon icon={Search01Icon} class="h-4 w-4" />
				{t('plus_repair.scan')}
			</button>
		{/if}
		{#if editable && pl?.owned && !isLocalList && !isLiked && !isOnRepeat}
			<button class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/10"
				disabled={updatingFromSpotify || spotifyBusy || moving || repairApplying} onclick={() => run(() => openImportForPlaylist(id, pl?.title ?? id))}>
				<HugeiconsIcon icon={SpotifyIcon} class="h-4 w-4" />
				{t('import.append_action')}
			</button>
		{/if}
		{#if editable && (pl?.owned || isLocalList)}
			<button class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/10"
				disabled={updatingFromSpotify || spotifyBusy || moving} onclick={() => run(openSpotifyBinding)}>
				<HugeiconsIcon icon={SpotifyIcon} class="h-4 w-4" />
				{t(spotify ? 'import.change_source' : 'import.bind_source')}
			</button>
			{#if spotify}
				{#if spotify.addOnly}
					<button class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/10"
						disabled={updatingFromSpotify || moving || repairApplying} onclick={() => run(() => gapsOpen = true)}>
						<HugeiconsIcon icon={Search01Icon} class="h-4 w-4" /> {t('import.gaps_title')}
					</button>
				{/if}
				<label class="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/10">
					<span class="flex-1">{t('import.keep_updated')}</span>
					<Switch size="sm" checked={spotify.auto} disabled={updatingFromSpotify || spotifyBusy} onCheckedChange={setAutoUpdate} />
				</label>
				<label class="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/10">
					<span class="flex-1">{t('import.append_only')}</span>
					<Switch size="sm" checked={spotify.addOnly} disabled={updatingFromSpotify || spotifyBusy} onCheckedChange={setAddOnly} />
				</label>
				<p class="max-w-64 px-2 pb-1 text-xs text-muted-foreground">{t(spotify.addOnly ? 'import.append_description' : 'import.mirror_description')}</p>
			{/if}
		{/if}
		{#if editable}
			<button
				class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/10"
				onclick={() => run(() => (editing = true))}
			>
				<HugeiconsIcon icon={PencilEdit02Icon} class="h-4 w-4" /> {t('player.edit_playlist')}
			</button>
			<button
				class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-destructive hover:bg-destructive/10"
				onclick={() => run(() => (confirmingDelete = true))}
			>
				<HugeiconsIcon icon={Delete02Icon} class="h-4 w-4" /> {t('player.delete_playlist')}
			</button>
		{/if}
	</div>
{/if}

{#if editable}
	<EditPlaylistDialog
		bind:open={editing}
		{id}
		title={pl?.title}
		description={pl?.description}
		privacy={pl?.privacy}
		collaborative={pl?.collaborative}
		cover={pl?.cover}
		fallback={pl?.thumbnail}
		onchange={applyEdit}
	/>
{/if}

{#if editable}
	<!-- Closing it mid-request is refused: the delete is already on its way, and a dialog that
	     vanished would leave its answer (an error toast, or the jump to Library) unexplained. -->
	<AlertDialog.Root bind:open={() => confirmingDelete, (v) => !deleting && (confirmingDelete = v)}>
		<AlertDialog.Content>
			<AlertDialog.Header>
				<AlertDialog.Media class="bg-destructive/10 text-destructive">
					<HugeiconsIcon icon={Delete02Icon} />
				</AlertDialog.Media>
				<AlertDialog.Title>{t('library.delete_playlist_confirm')}</AlertDialog.Title>
				<AlertDialog.Description>
					{t(isLocalList ? 'library.delete_playlist_desc_local' : 'library.delete_playlist_desc', {
						title: pl?.title ?? t('common.playlist_singular')
					})}
				</AlertDialog.Description>
			</AlertDialog.Header>
			<AlertDialog.Footer>
				<AlertDialog.Cancel disabled={deleting}>{t('common.cancel')}</AlertDialog.Cancel>
				<!-- bits-ui's Action is a plain button (only Cancel closes the dialog), which is what
				     keeps it open until the request answers. -->
				<AlertDialog.Action variant="destructive" onclick={deleteThisPlaylist} disabled={deleting}>
					{deleting ? t('common.loading') : t('common.delete')}
				</AlertDialog.Action>
			</AlertDialog.Footer>
		</AlertDialog.Content>
	</AlertDialog.Root>
{/if}

{#if replacementTarget}
	{#key replacementTarget.set_video_id}
		<PlaylistReplacementDialog original={replacementTarget} onClose={() => replacementTarget = null} replace={async candidate => { await replaceTrack(candidate); }} busy={moving} />
	{/key}
{/if}

{#if bindingSpotify}
	<Dialog.Root open onOpenChange={open => { if (!open && !spotifyBusy) bindingSpotify = false; }}>
		<Dialog.Content class="sm:max-w-md">
			<Dialog.Header>
				<Dialog.Title>{t('import.bind_source')}</Dialog.Title>
				<Dialog.Description>{t('import.bind_description')}</Dialog.Description>
			</Dialog.Header>
			<form class="space-y-3" onsubmit={e => { e.preventDefault(); void bindSpotify(); }}>
				<input class="w-full rounded-md border bg-background px-3 py-2" aria-label={t('import.spotify_link')} placeholder="https://open.spotify.com/playlist/…" bind:value={spotifyLink} disabled={spotifyBusy} />
				{#if spotifyError}<p role="alert" class="text-sm text-destructive">{spotifyError}</p>{/if}
				<Dialog.Footer>
					<Button type="button" variant="outline" onclick={() => bindingSpotify = false} disabled={spotifyBusy}>{t('common.close')}</Button>
					<Button type="submit" disabled={!spotifyLink.trim() || spotifyBusy}>{t(spotifyBusy ? 'common.loading' : 'import.bind_source')}</Button>
				</Dialog.Footer>
			</form>
		</Dialog.Content>
	</Dialog.Root>
{/if}

{#if repairOpen}
	<PlaylistRepairDialog readRows={scanRepairRows} apply={applyRepairBatch} onClose={() => repairOpen = false}
		editable={editable && !isLocalList && !isLiked} busy={repairApplying || moving} />
{/if}

{#if gapsOpen}
	<SpotifyGapsDialog playlistId={id} onClose={changed => { gapsOpen = false; if (changed) { invalidateCachedPrefix(`playlist:${id}`); void load(id); if (isLocalList) refreshLocalPlaylists(); } }} />
{/if}
