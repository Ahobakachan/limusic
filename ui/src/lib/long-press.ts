/** A deliberate hold should enter selection, not start playback or break a normal drag. */
export const LONG_PRESS_MS = 450;
export const LONG_PRESS_SLOP = 6;
type Point = { pointerId: number; clientX: number; clientY: number };
type Schedule = (callback: () => void, delay: number) => () => void;

const realSchedule: Schedule = (callback, delay) => {
	const timer = setTimeout(callback, delay);
	return () => clearTimeout(timer);
};

/** Pure gesture state, with a replaceable clock for deterministic regression checks. */
export function longPressGesture(schedule: Schedule = realSchedule) {
	let pending: Point | undefined;
	let stopTimer: (() => void) | undefined;
	let suppressClick = false;
	function cancel() {
		stopTimer?.();
		stopTimer = undefined;
		pending = undefined;
	}
	return {
		start(point: Point, activate?: () => boolean) {
			cancel();
			suppressClick = false;
			if (!activate) return;
			pending = point;
			stopTimer = schedule(() => {
				pending = undefined;
				stopTimer = undefined;
				// A virtualized row may have changed identity since the press started.
				suppressClick = activate();
			}, LONG_PRESS_MS);
		},
		move(point: Point) {
			if (pending?.pointerId !== point.pointerId) return;
			if (Math.hypot(point.clientX - pending.clientX, point.clientY - pending.clientY) > LONG_PRESS_SLOP)
				cancel();
		},
		end(pointerId: number) {
			if (pending?.pointerId === pointerId) cancel();
		},
		cancel,
		consumeClick(detail: number) {
			// Keyboard/assistive clicks are not a mouse release. A new pointerdown resets suppression.
			if (!suppressClick || !detail) return false;
			suppressClick = false;
			return true;
		}
	};
}

/** Svelte action. The window listeners only exist while this row is being pressed; no listeners
 * per parked/virtualized row. Use capture for the release click, since the newly inserted
 * checkbox or shifted control can be the release target. */
export function longPressSelect(node: HTMLElement, arm: () => (() => boolean) | undefined, schedule?: Schedule) {
	const gesture = longPressGesture(schedule);
	let controller: AbortController | undefined;
	function stop() {
		controller?.abort();
		controller = undefined;
		gesture.cancel();
	}
	function down(event: PointerEvent) {
		stop();
		gesture.start(event); // forget a hold that did not generate a click
		if (!event.isPrimary || event.button !== 0 || (event.pointerType && event.pointerType !== 'mouse')) return;
		const control = event.target instanceof Element && event.target.closest(
			'button, a, input, select, textarea, label, [contenteditable], [data-reorder-handle="true"], [role="button"], [role="checkbox"], [role="slider"], [role="menuitem"]'
		);
		if (control && control !== node && !control.hasAttribute('data-hold-track')) return;
		const activate = arm();
		if (!activate) return;
		const pointerId = event.pointerId;
		controller = new AbortController();
		const opts = { capture: true, signal: controller.signal };
		gesture.start({ pointerId, clientX: event.clientX, clientY: event.clientY }, activate);
		window.addEventListener('pointermove', (e) => {
			gesture.move(e);
			// Some native drag paths don't deliver pointerup to the page.
			if (e.pointerId === pointerId && !(e.buttons & 1)) stop();
		}, opts);
		window.addEventListener('pointerup', (e) => { if (e.pointerId === pointerId) stop(); }, opts);
		window.addEventListener('pointercancel', (e) => { if (e.pointerId === pointerId) stop(); }, opts);
		window.addEventListener('dragstart', stop, opts);
		window.addEventListener('scroll', (e) => {
			if (e.target === document || e.target === window || (e.target instanceof Element && e.target.contains(node))) stop();
		}, opts);
		window.addEventListener('blur', stop, opts);
		window.addEventListener('contextmenu', stop, opts);
	}
	function captureClick(event: MouseEvent) {
		if (!gesture.consumeClick(event.detail)) return;
		event.preventDefault();
		event.stopImmediatePropagation();
	}
	node.addEventListener('pointerdown', down, true);
	node.addEventListener('pointerleave', stop);
	node.addEventListener('click', captureClick, true);
	return {
		destroy() {
			stop();
			node.removeEventListener('pointerdown', down, true);
			node.removeEventListener('pointerleave', stop);
			node.removeEventListener('click', captureClick, true);
		}
	};
}
