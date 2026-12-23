import { edgeVelocity } from './dnd.ts';
import { LONG_PRESS_MS, LONG_PRESS_SLOP } from './long-press.ts';

export type RowPress = {
	hold: () => boolean;
	beginDrag: () => boolean;
	aim: (x: number, y: number) => void;
	drop: () => void;
	cancel: () => void;
};

/** One listener on the scroll container, surviving virtualization of the source row. Mouse
 * movement, not HTML5 dragstart/pointercancel, decides between a hold and a drag. */
export function playlistGesture(node: HTMLElement, arm: (index: number) => RowPress | undefined) {
	let cleanup: (() => void) | undefined;
	let swallow = false;
	function down(e: MouseEvent) {
		cleanup?.();
		swallow = false;
		if (e.button !== 0 || !(e.target instanceof Element)) return;
		const row = e.target.closest<HTMLElement>('[data-playlist-index]');
		if (!row || !node.contains(row)) return;
		const control = e.target.closest('button,a,input,select,textarea,label,[contenteditable],[role="checkbox"],[role="slider"],[role="menuitem"]');
		if (control && row.contains(control) && !control.hasAttribute('data-hold-track')) return;
		const candidate = arm(Number(row.dataset.playlistIndex));
		if (!candidate) return;
		const press: RowPress = candidate;
		const abort = new AbortController();
		const opts = { capture: true, signal: abort.signal };
		const startX = e.clientX, startY = e.clientY;
		let x = startX, y = startY;
		let mode: 'pending' | 'held' | 'drag' | 'cancelled' = 'pending';
		let frame = 0, last = 0;
		const timer = setTimeout(() => {
			if (mode === 'pending' && press.hold()) { mode = 'held'; swallow = true; }
		}, LONG_PRESS_MS);
		function stop(cancel = true) {
			clearTimeout(timer);
			cancelAnimationFrame(frame);
			abort.abort();
			cleanup = undefined;
			if (cancel) press.cancel();
		}
		cleanup = () => stop();
		function step(now: number) {
			const box = node.getBoundingClientRect();
			const dt = last ? Math.min(50, now - last) / 1000 : 0;
			last = now;
			if (x >= box.left && x <= box.right && y >= box.top - 28 && y <= box.bottom + 28)
				node.scrollTop += edgeVelocity(y, box.top, box.bottom, true) * dt;
			const rail = document.elementFromPoint(x,y)?.closest<HTMLElement>('[data-playlist-copy-scroll]');
			if (rail) {
				const r = rail.getBoundingClientRect();
				rail.scrollTop += edgeVelocity(y,r.top,r.bottom,true) * dt;
			}
			press.aim(x, y);
			frame = requestAnimationFrame(step);
		}
		window.addEventListener('mousemove', (ev) => {
			if (!(ev.buttons & 1)) { stop(); return; }
			x = ev.clientX; y = ev.clientY;
			if (mode === 'pending' && Math.hypot(x - startX, y - startY) > LONG_PRESS_SLOP) {
				clearTimeout(timer);
				mode = press.beginDrag() ? 'drag' : 'cancelled';
				swallow = true;
				if (mode === 'drag') frame = requestAnimationFrame(step);
			}
			if (mode === 'drag') { ev.preventDefault(); press.aim(x, y); }
		}, opts);
		window.addEventListener('mouseup', (ev) => {
			if (ev.button !== 0) return;
			if (mode === 'drag') {
				press.aim(ev.clientX, ev.clientY);
				stop(false);
				press.drop();
			} else stop();
		}, opts);
		window.addEventListener('dragstart', (ev) => ev.preventDefault(), opts);
		window.addEventListener('selectstart', (ev) => ev.preventDefault(), opts);
		window.addEventListener('blur', () => stop(), opts);
		window.addEventListener('keydown', (ev) => {
			if (ev.key === 'Escape') { swallow = mode !== 'pending'; stop(); }
		}, opts);
		node.addEventListener('scroll', () => {
			if (mode === 'pending') stop();
		}, opts);
	}
	function click(e: MouseEvent) {
		if (!swallow || !e.detail) return;
		swallow = false;
		e.preventDefault(); e.stopImmediatePropagation();
	}
	node.addEventListener('mousedown', down, true);
	node.addEventListener('click', click, true);
	return () => {
		cleanup?.();
		node.removeEventListener('mousedown', down, true);
		node.removeEventListener('click', click, true);
	};
}
