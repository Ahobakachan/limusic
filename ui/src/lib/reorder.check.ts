// Self-check for playlist row reordering (`reorder.ts`).
// Run with:
//     node --experimental-strip-types ui/src/lib/reorder.check.ts
//
// Prints "ok" and exits 0, or throws on the first broken invariant.
import type { SongItem } from './api.ts';
import { canDropAt, reorder, successorId, orderReadbackStatus } from './reorder.ts';

function ok(cond: boolean, what: string): void {
	if (!cond) throw new Error(`FAIL: ${what}`);
}

const song = (id: string, set_video_id?: string): SongItem => ({
	video_id: id,
	title: id,
	artists: '',
	set_video_id
});

const items = [song('a', 'sv_a'), song('b', 'sv_b'), song('c', 'sv_c'), song('d', 'sv_d')];

// --- reorder -----------------------------------------------------------------------------------
const down = reorder(items, 0, 3);
ok(down.map((s) => s.video_id).join(',') === 'b,c,a,d', 'move down');
ok(down !== items, 'returns a new array on change');

const up = reorder(items, 2, 0);
ok(up.map((s) => s.video_id).join(',') === 'c,a,b,d', 'move up');

const noop1 = reorder(items, 1, 1);
ok(noop1 === items, 'no-op when dropAt === from returns same array');

const noop2 = reorder(items, 1, 2);
ok(noop2 === items, 'no-op when dropAt === from + 1 returns same array');

const end = reorder(items, 0, 4);
ok(end.map((s) => s.video_id).join(',') === 'b,c,d,a', 'move to the very end');

// --- successorId -------------------------------------------------------------------------------
ok(successorId(items, 0, 2) === 'sv_c', 'successorId for middle row');
ok(successorId(items, 0, 4) === null, 'successorId at or past end is null');

// --- canDropAt ---------------------------------------------------------------------------------
ok(canDropAt(2, items, true) === true, 'can drop in middle when hasMore is true');
ok(canDropAt(4, items, true) === false, 'cannot drop at end when hasMore is true');
ok(canDropAt(4, items, false) === true, 'can drop at end when hasMore is false');
const itemsMissing = [song('a', 'sv_a'), song('b'), song('c', 'sv_c')];
ok(canDropAt(1, itemsMissing, false) === false, 'cannot drop in front of row without set_video_id');
ok(canDropAt(2, itemsMissing, false) === true, 'can drop after row without set_video_id');

console.log('ok');

// Exhaust every nonempty selection and every original boundary across a six-row
// playlist, including repeated video IDs. Replaying the exact backend commands must
// produce the same order as the independently constructed stable block.
import { planGroupMove, groupPositionBoundary, canDropGroupAt } from './reorder.ts';
const repeated = Array.from({ length: 6 }, (_, i) => song(i % 2 ? 'same' : 'other', String(i)));
let cases = 0;
for (let mask = 1; mask < 1 << repeated.length; mask++) {
	const selected = new Set(repeated.filter((_, i) => mask & (1 << i)).map((r) => r.set_video_id!));
	for (let boundary = 0; boundary <= repeated.length; boundary++) {
		const plan = planGroupMove(repeated, selected, boundary);
		ok(!!plan, 'valid group plan');
		const working = [...repeated];
		for (const { id, before } of plan!.moves) {
			const from = working.findIndex((r) => r.set_video_id === id);
			ok(from >= 0, 'move source exists');
			const [row] = working.splice(from, 1);
			const at = before === null ? working.length : working.findIndex((r) => r.set_video_id === before);
			ok(at >= 0, 'move target exists');
			working.splice(at, 0, row);
		}
		const group = repeated.filter((r) => selected.has(r.set_video_id!));
		const rest = repeated.filter((r) => !selected.has(r.set_video_id!));
		const at = repeated.slice(0, boundary).filter((r) => !selected.has(r.set_video_id!)).length;
		const expected = [...rest.slice(0, at), ...group, ...rest.slice(at)];
		ok(working.every((r, i) => r === expected[i]), 'commands match expected order');
		ok(plan!.items.every((r, i) => r === expected[i]), 'preview matches expected order');
		cases++;
	}
	for (let pos = 1; pos <= repeated.length - selected.size + 1; pos++) {
		const bound = groupPositionBoundary(repeated, selected, pos);
		ok(bound !== null, 'valid absolute position');
		const plan = planGroupMove(repeated, selected, bound!)!;
		ok(plan.items.findIndex((r) => selected.has(r.set_video_id!)) === pos - 1, 'exact final position');
		cases++;
	}
}
ok(planGroupMove(items, new Set(['sv_a']), items.length, true) === null, 'cannot append to unloaded playlist');
ok(planGroupMove(itemsMissing, new Set(['sv_a']), 1) === null, 'cannot move before an unknown occurrence');
ok(planGroupMove(items, new Set(['missing']), 0) === null, 'cannot move a stale selection');
ok(planGroupMove([items[0], items[0]], new Set(['sv_a']), 0) === null, 'cannot move ambiguous occurrence');
ok(groupPositionBoundary(items, new Set(['sv_a']), 0) === null, 'reject zero position');
ok(groupPositionBoundary(items, new Set(['sv_a']), 5) === null, 'reject out of range position');
console.log(`ok: ${cases} group-move/position cases`);

ok(canDropGroupAt(items, new Set(['sv_c', 'sv_d']), 2, true) === false, 'selected suffix cannot anchor an unloaded end');
ok(canDropGroupAt(items, new Set(['sv_b']), 1, true) === true, 'skip selected row to known anchor');
ok(canDropGroupAt(itemsMissing, new Set(['sv_a']), 0, false) === false, 'unknown successor rejected');

ok(orderReadbackStatus(end, items, false, true) === 'different', 'HTTP OK with unchanged order is not a saved move');
ok(orderReadbackStatus(end, end.slice(0, 2), true, true) === 'more', 'page through confirmed prefix');
ok(orderReadbackStatus(end, end, false, true) === 'match', 'complete saved order matches');
ok(orderReadbackStatus(end.slice(0, 2), end, false, false) === 'match', 'known partial order matches');
ok(orderReadbackStatus([song('a','1'), song('a','2')], [song('a','2'), song('a','1')], false, true) === 'different', 'duplicate occurrences verified separately');
ok(orderReadbackStatus(end, end.slice(0,2), false, true) === 'different', 'missing rows not accepted');

import { applyPlaylistMove, planRestoreOrder } from './reorder.ts';
for (let mask = 1; mask < 1 << repeated.length; mask++) {
	const selected = new Set(repeated.filter((_, i) => mask & (1 << i)).map(r => r.set_video_id!));
	for (let boundary = 0; boundary <= repeated.length; boundary++) {
		const plan = planGroupMove(repeated, selected, boundary)!;
		let working = repeated;
		for (const step of plan.moves) {
			working = applyPlaylistMove(working, step);
			const restore = planRestoreOrder(working, repeated, selected);
			ok(restore !== null, 'can restore each interrupted group move');
			const restored = restore!.reduce(applyPlaylistMove, working);
			ok(restored.every((row,i) => row === repeated[i]), 'restores exact original after partial edit');
		}
	}
}
ok(planRestoreOrder([items[0],items[2],items[1],items[3]], items, new Set(['sv_a'])) === null, 'rollback refuses unrelated reorder');
ok(planRestoreOrder(items.slice(1), items, new Set(['sv_a'])) === null, 'rollback refuses removal');
console.log('ok: rollback checks');

import { appendPlaylistPage } from './reorder.ts';
const duplicates = appendPlaylistPage([song('same','x')],[song('same','y')]);
ok(duplicates.length === 2, 'distinct duplicate occurrences preserved in server page order');
let rejected = false;
try { appendPlaylistPage([song('same','x')],[song('same','x')]); } catch { rejected = true; }
ok(rejected, 'overlapping occurrence in stale continuation rejected');
