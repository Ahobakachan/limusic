// Pure logic for reordering playlist rows.
import type { SongItem } from './api.ts';
import { moveTarget } from './queue.ts';

// `dropAt` is the index the dragged row goes in front of.
export function reorder<T>(items: T[], from: number, dropAt: number): T[] {
	const to = moveTarget(from, dropAt);
	if (to === null) return items;
	const copy = [...items];
	const [item] = copy.splice(from, 1);
	copy.splice(to, 0, item);
	return copy;
}

// The `set_video_id` of the row the dragged item lands in front of, telling YouTube where to move it.
export function successorId(items: SongItem[], from: number, dropAt: number): string | null {
	if (dropAt >= items.length) return null;
	return items[dropAt]?.set_video_id ?? null;
}

// Forbids dropping at the end of loaded rows while more pages exist, or in front of rows without a set_video_id yet.
export function canDropAt(dropAt: number, items: { set_video_id?: string }[], hasMore: boolean): boolean {
	if (hasMore && dropAt === items.length) return false;
	if (dropAt < items.length && !items[dropAt]?.set_video_id) return false;
	return true;
}

// A group is defined by playlist occurrence IDs, so duplicate videos remain distinct.
// dropAt is a boundary in the original list; selected rows are removed before inserting.
export function planGroupMove<T extends { set_video_id?: string }>(
	items: T[], selected: ReadonlySet<string>, dropAt: number, hasMore = false
): { items: T[]; moves: { id: string; before: string | null }[] } | null {
	if (!Number.isInteger(dropAt) || dropAt < 0 || dropAt > items.length || !selected.size) return null;
	const ids = items.map((item) => item.set_video_id);
	const known = ids.filter((id): id is string => !!id);
	if (new Set(known).size !== known.length) return null;
	const isSelected = (item: T) => !!item.set_video_id && selected.has(item.set_video_id);
	const group = items.filter(isSelected);
	if (group.length !== selected.size) return null;
	const remaining = items.filter((item) => !isSelected(item));
	const at = items.slice(0, dropAt).filter((item) => !isSelected(item)).length;
	const successor = remaining[at];
	if (successor ? !successor.set_video_id : hasMore) return null;
	const result = [...remaining.slice(0, at), ...group, ...remaining.slice(at)];
	if (result.every((item, i) => item === items[i])) return { items, moves: [] };
	// Work backwards, anchoring each moved occurrence to the next one. Simulate the
	// backend's single-row writes to avoid sending moves that are already satisfied.
	const working = [...items];
	const moves: { id: string; before: string | null }[] = [];
	let before = successor?.set_video_id ?? null;
	for (let i = group.length - 1; i >= 0; i--) {
		const item = group[i];
		const id = item.set_video_id!;
		const from = working.indexOf(item);
		const dest = before === null ? working.length : working.findIndex((r) => r.set_video_id === before);
		if (from < 0 || dest < 0) return null;
		if (from + 1 !== dest) {
			working.splice(from, 1);
			working.splice(dest > from ? dest - 1 : dest, 0, item);
			moves.push({ id, before });
		}
		before = id;
	}
	return { items: result, moves };
}

// The requested position is the 1-based position of the first row AFTER moving the group.
export function groupPositionBoundary<T extends { set_video_id?: string }>(
	items: T[], selected: ReadonlySet<string>, position: number
): number | null {
	if (!Number.isInteger(position) || position < 1 || position > items.length - selected.size + 1) return null;
	let remaining = 0;
	for (let i = 0; i < items.length; i++) {
		if (items[i].set_video_id && selected.has(items[i].set_video_id!)) continue;
		if (++remaining === position) return i;
	}
	return items.length;
}

// Cheap validation for dragover: skip selected rows to find the first real anchor.
export function canDropGroupAt(
	items: { set_video_id?: string }[], selected: ReadonlySet<string>, dropAt: number, hasMore: boolean
): boolean {
	if (dropAt < 0 || dropAt > items.length) return false;
	for (let i = dropAt; i < items.length; i++) {
		const id = items[i].set_video_id;
		if (!id || !selected.has(id)) return !!id;
	}
	return !hasMore;
}

/** A successful HTTP edit isn't proof that the order was saved. Check actual row identities,
 *  not video IDs alone (duplicates), and keep paging only while the known prefix still agrees. */
export function orderReadbackStatus(
	expected: SongItem[], actual: SongItem[], hasMore: boolean, expectedComplete: boolean
): 'match' | 'more' | 'different' {
	for (let i = 0; i < Math.min(expected.length, actual.length); i++) {
		if (actual[i].video_id !== expected[i].video_id || actual[i].set_video_id !== expected[i].set_video_id)
			return 'different';
	}
	if (actual.length < expected.length) return hasMore ? 'more' : 'different';
	if (expectedComplete && (actual.length !== expected.length || hasMore)) return 'different';
	return 'match';
}

export type PlaylistMove = { id: string; before: string | null };

export function applyPlaylistMove<T extends { set_video_id?: string }>(items: T[], step: PlaylistMove): T[] {
	const from = items.findIndex(r => r.set_video_id === step.id);
	const to = step.before === null ? items.length : items.findIndex(r => r.set_video_id === step.before);
	if (from < 0 || to < 0 || step.id === step.before) throw new Error('Invalid playlist occurrence');
	return reorder(items, from, to);
}

/** Restore only our selected occurrences; never undo an unrelated addition, removal or move. */
export function planRestoreOrder<T extends { set_video_id?: string }>(
	current: T[], original: T[], selected: ReadonlySet<string>
): PlaylistMove[] | null {
	const a = current.map(r => r.set_video_id), b = original.map(r => r.set_video_id);
	const originalIds = new Set(b);
	if (a.length !== b.length || a.some(id => !id) || b.some(id => !id) ||
		new Set(a).size !== a.length || originalIds.size !== b.length ||
		a.some(id => !originalIds.has(id))) return null;
	const outside = (ids: (string | undefined)[]) => ids.filter(id => !selected.has(id!));
	const x = outside(a), y = outside(b);
	if (x.some((id, i) => id !== y[i])) return null;
	let working = current;
	const moves: PlaylistMove[] = [];
	for (let i = b.length - 1; i >= 0; i--) {
		const id = b[i]!;
		if (!selected.has(id)) continue;
		const step = { id, before: b[i + 1] ?? null };
		const next = applyPlaylistMove(working, step);
		if (next !== working) moves.push(step);
		working = next;
	}
	return working.every((r,i) => r.set_video_id === b[i]) ? moves : null;
}

/** One real continuation at a time. Repeated occurrence IDs indicate an overlapping/stale page,
 * not duplicate songs (those get distinct setVideoIds). */
export function appendPlaylistPage(before: SongItem[], next: SongItem[]): SongItem[] {
	const seen = new Set(before.map(r => r.set_video_id).filter(Boolean));
	for (const r of next) {
		if (!r.set_video_id) continue;
		if (seen.has(r.set_video_id)) throw new Error('Overlapping playlist continuation');
		seen.add(r.set_video_id);
	}
	return [...before, ...next];
}
