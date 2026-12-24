import { edgeVelocity, PLAYLIST_ROW_MIME } from './dnd.ts';
import { LONG_PRESS_MS, LONG_PRESS_SLOP } from './long-press.ts';

export type RowPress = {
	hold: () => boolean;
	beginDrag: () => boolean;
	aim: (x: number, y: number) => void;
	drop: () => void;
	cancel: () => void;
};

/** One listener on the scroll container, surviving virtualization of the source row.
 * Native drags for non-selection rows, mouse movement for selected groups. */
export function playlistGesture(node: HTMLElement, arm: (index: number) => RowPress | undefined) {
	let cleanup: (() => void) | undefined;
	let swallow = false;
	let stopNativeHold: (() => void) | undefined;
	let nativeArmed: { row: HTMLElement; press: RowPress } | undefined;

	// The original playlist rows used HTML5 drag/drop. Keep that path for ordinary
	// single-row dragging; the multi-selection gesture still uses window mouse events.
	function nativeStart(e: DragEvent) {
		const armed = nativeArmed;
		stopNativeHold?.();
		nativeArmed = undefined;
		const row = (e.target instanceof Element) ? e.target.closest<HTMLElement>('[data-playlist-index]') : null;
		if (!row || !node.contains(row)) return;
		if (swallow || !row.draggable) { e.preventDefault(); return; }
		if (e.defaultPrevented || !armed || armed.row !== row || !e.dataTransfer || !armed.press.beginDrag()) {
			e.preventDefault(); return;
		}
		const press = armed.press;
		e.dataTransfer.setData(PLAYLIST_ROW_MIME, row.dataset.playlistIndex ?? '');
		e.dataTransfer.effectAllowed = 'copyMove';
		swallow = true;
		const abort = new AbortController();
		const opts = { capture: true, signal: abort.signal };
		let x = e.clientX, y = e.clientY, last = performance.now(), lastOver = last;
		function stop(cancel = true) {
			clearInterval(timer);
			abort.abort();
			cleanup = undefined;
			if (cancel) press.cancel();
		}
		cleanup = () => stop();
		const timer = setInterval(() => {
			const now = performance.now();
			if (now - lastOver > 3000) { stop(); return; }
			const dt = Math.min(50, now - last) / 1000;
			last = now;
			scrollEdges(node, x, y, dt);
			press.aim(x, y);
		}, 16);
		window.addEventListener('dragover', (ev) => {
			if (!ev.dataTransfer?.types.includes(PLAYLIST_ROW_MIME)) return;
			x = ev.clientX; y = ev.clientY; lastOver = performance.now();
			ev.preventDefault();
			ev.dataTransfer.dropEffect = document.elementFromPoint(x,y)?.closest('[data-playlist-copy-target]') ? 'copy' : 'move';
			press.aim(x,y);
		}, opts);
		window.addEventListener('drop', (ev) => {
			if (!ev.dataTransfer?.types.includes(PLAYLIST_ROW_MIME)) return;
			ev.preventDefault(); ev.stopPropagation();
			press.aim(ev.clientX, ev.clientY);
			stop(false);
			press.drop();
		}, opts);
		window.addEventListener('dragend', () => stop(), opts);
		window.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') stop(); }, opts);
	}
	function mouseUp() { stopNativeHold?.(); nativeArmed = undefined; }

	function down(e: PointerEvent) {
		cleanup?.();
		stopNativeHold?.();
		nativeArmed = undefined;
		swallow = false;
		if (e.button !== 0 || e.isPrimary === false || !(e.target instanceof Element)) return;
		const row = e.target.closest<HTMLElement>('[data-playlist-index]');
		if (!row || !node.contains(row)) return;
		const control = e.target.closest('button,a,input,select,textarea,label,[contenteditable],[role="checkbox"],[role="slider"],[role="menuitem"]');
		if (control && row.contains(control) && !control.hasAttribute('data-hold-track')) return;
		const candidate = arm(Number(row.dataset.playlistIndex));
		if (!candidate) return;
		const press: RowPress = candidate;
		if (row.draggable) {
			nativeArmed = {row, press};
			const abort = new AbortController();
			const opts = { capture: true, signal: abort.signal };
			const timer = setTimeout(() => {
				if (nativeArmed?.row === row && press.hold()) {
					swallow = true;
					nativeArmed = undefined;
				}
				stopNativeHold?.();
			}, LONG_PRESS_MS);
			stopNativeHold = () => {
				clearTimeout(timer);
				abort.abort();
				stopNativeHold = undefined;
			};
			window.addEventListener('mousemove', (ev) => {
				if (!(ev.buttons & 1)) mouseUp();
				else if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > LONG_PRESS_SLOP)
					stopNativeHold?.(); // motion cancels hold, but keeps native drag armed
			}, opts);
			window.addEventListener('blur', mouseUp, opts);
			window.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') mouseUp(); }, opts);
			node.addEventListener('scroll', mouseUp, opts);
			return;
		}
		const abort = new AbortController();
		const opts = { capture: true, signal: abort.signal };
		const startX = e.clientX, startY = e.clientY;
		let x = startX, y = startY;
		let mode: 'pending' | 'held' | 'drag' | 'cancelled' = 'pending';
		let frame = 0, last = 0, stopped = false;
		const pointerId = e.pointerId;
		const timer = setTimeout(() => {
			if (mode === 'pending' && press.hold()) { mode = 'held'; swallow = true; }
		}, LONG_PRESS_MS);
		function stop(cancel = true) {
			if (stopped) return;
			stopped = true;
			clearTimeout(timer);
			cancelAnimationFrame(frame);
			abort.abort();
			cleanup = undefined;
			// Capture belongs to the stable scroll container, not the virtualized source row.
			try { if (node.hasPointerCapture?.(pointerId)) node.releasePointerCapture(pointerId); } catch {}
			if (cancel) press.cancel();
		}
		cleanup = () => stop();
		function step(now: number) {
			if (stopped) return;
			try {
				const dt = last ? Math.min(50, now - last) / 1000 : 0;
				last = now;
				scrollEdges(node, x, y, dt);
				press.aim(x, y);
				frame = requestAnimationFrame(step);
			} catch { stop(); } // never strand dimmed rows if a scroll/layout callback fails
		}
		window.addEventListener('pointermove', (ev) => {
			if (ev.pointerId !== pointerId) return;
			if (!(ev.buttons & 1)) { stop(); return; }
			x = ev.clientX; y = ev.clientY;
			if (mode === 'pending' && Math.hypot(x - startX, y - startY) > LONG_PRESS_SLOP) {
				clearTimeout(timer);
				mode = press.beginDrag() ? 'drag' : 'cancelled';
				swallow = true;
				if (mode === 'drag') {
					try { node.setPointerCapture?.(pointerId); } catch { /* window listeners remain */ }
					frame = requestAnimationFrame(step);
				}
			}
			if (mode === 'drag') {
				ev.preventDefault();
				try { press.aim(x, y); } catch { stop(); }
			}
		}, opts);
		window.addEventListener('pointerup', (ev) => {
			if (ev.pointerId !== pointerId || ev.button !== 0) return;
			if (mode === 'drag') {
				try { press.aim(ev.clientX, ev.clientY); }
				catch { stop(); return; }
				stop(false);
				try { press.drop(); } finally { press.cancel(); }
			} else stop();
		}, opts);
		window.addEventListener('pointercancel', (ev) => { if (ev.pointerId === pointerId) stop(); }, opts);
		node.addEventListener('lostpointercapture', (ev) => { if (ev.pointerId === pointerId) stop(); }, opts);
		window.addEventListener('dragstart', (ev) => { ev.preventDefault(); if (mode === 'drag') stop(); }, opts);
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
	node.addEventListener('pointerdown', down, true);
	node.addEventListener('dragstart', nativeStart, true);
	window.addEventListener('mouseup', mouseUp, true);
	node.addEventListener('click', click, true);
	return () => {
		cleanup?.();
		stopNativeHold?.();
		node.removeEventListener('pointerdown', down, true);
		node.removeEventListener('dragstart', nativeStart, true);
		window.removeEventListener('mouseup', mouseUp, true);
		nativeArmed = undefined;
		node.removeEventListener('click', click, true);
	};
}

function scrollEdges(node: HTMLElement, x: number, y: number, dt: number) {
	const box = node.getBoundingClientRect();
	if (x >= box.left && x <= box.right && y >= box.top - 28 && y <= box.bottom + 28)
		node.scrollTop += edgeVelocity(y, box.top, box.bottom, true) * dt;
	const rail = document.elementFromPoint(x,y)?.closest<HTMLElement>('[data-playlist-copy-scroll]');
	if (rail) {
		const r = rail.getBoundingClientRect();
		rail.scrollTop += edgeVelocity(y,r.top,r.bottom,true) * dt;
	}
}
