import { longPressGesture, longPressSelect, LONG_PRESS_MS, LONG_PRESS_SLOP } from './long-press.ts';
function ok(value: boolean, message: string) { if (!value) throw new Error(message); }
let timer: (() => void) | undefined;
const gesture = longPressGesture((callback, delay) => {
	ok(delay === LONG_PRESS_MS, 'correct long press threshold');
	timer = callback;
	return () => { timer = undefined; };
});
const point = { pointerId: 1, clientX: 10, clientY: 10 };
let selected = 0;
const activate = () => { selected++; return true; };
function expire() { const callback = timer; timer = undefined; callback?.(); }
gesture.start(point, activate);
gesture.end(1);
expire();
ok(selected === 0 && !gesture.consumeClick(1), 'short click plays as usual');
gesture.start(point, activate);
gesture.move({ ...point, clientX: 10 + LONG_PRESS_SLOP + 1 });
expire();
ok(selected === 0 && !gesture.consumeClick(1), 'drag cancels hold');
gesture.start(point, activate);
gesture.move({ ...point, clientX: 11 });
gesture.end(2);
expire();
gesture.end(1);
ok(selected === 1, 'tiny movement and unrelated pointer do not cancel hold');
ok(!gesture.consumeClick(0), 'keyboard click is not swallowed');
ok(gesture.consumeClick(1) && !gesture.consumeClick(1), 'release click swallowed once');
gesture.start(point, activate);
expire();
gesture.start(point);
ok(!gesture.consumeClick(1), 'new press resets release suppression');
gesture.start(point, () => false);
expire();
ok(!gesture.consumeClick(1), 'a stale row must not swallow a click');
gesture.start(point, activate);
gesture.cancel();
expire();
ok(selected === 2, 'scroll/blur/leave/unmount cancellation clears timer');
console.log('ok');

// Exercise the actual action's down/release/capture path with deterministic event targets.
class FakeElement extends EventTarget {
	closest() { return this; }
	hasAttribute() { return false; }
}
const row = new FakeElement();
const fakeWindow = new EventTarget();
Object.assign(globalThis, { Element: FakeElement, window: fakeWindow });
let held = 0;
const action = longPressSelect(row as unknown as HTMLElement, () => () => { held++; return true; }, (cb) => { timer = cb; return () => { timer = undefined; }; });
const event = (type: string, extra: Record<string, unknown> = {}) => Object.assign(new Event(type, {cancelable: true}), {pointerId: 1, clientX: 10, clientY: 10, isPrimary: true, button: 0, pointerType: 'mouse', buttons: 1, ...extra});
row.dispatchEvent(event('pointerdown'));
expire();
fakeWindow.dispatchEvent(event('pointerup', {buttons:0}));
const release = event('click', {detail:1});
row.dispatchEvent(release);
ok(held === 1 && release.defaultPrevented, 'row action activates then consumes release click');
row.dispatchEvent(event('pointerdown'));
fakeWindow.dispatchEvent(event('dragstart'));
expire();
ok(held === 1, 'native drag cancels action');
row.dispatchEvent(event('pointerdown', {pointerType:''}));
expire();
ok(held === 2, 'empty pointerType still supports primary left click');
action.destroy();
