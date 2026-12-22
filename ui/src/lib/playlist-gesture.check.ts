import { playlistGesture } from './playlist-gesture.ts';
function ok(value: boolean, why: string) { if (!value) throw new Error(why); }
class FakeElement extends EventTarget {
	dataset = { playlistIndex: '12' };
	contains() { return true; }
	closest(selector: string) { return selector === '[data-playlist-index]' ? this : null; }
}
const node = new FakeElement();
const win = new EventTarget();
let callback: (()=>void) | undefined;
Object.assign(globalThis, {
	Element: FakeElement, window: win,
	setTimeout: (cb:()=>void) => { callback = cb; return 1; },
	clearTimeout: () => { callback = undefined; },
	requestAnimationFrame: () => 1, cancelAnimationFrame: () => {}
});
let holds=0, drags=0, aims=0, drops=0, cancels=0;
let allowHold=true;
const destroy=playlistGesture(node as unknown as HTMLElement, index => {
	ok(index===12,'correct occurrence index');
	return {hold:()=>{if (!allowHold) return false; holds++;return true;},beginDrag:()=>{drags++;return true;},aim:()=>{aims++;},drop:()=>{drops++;},cancel:()=>{cancels++;}};
});
const ev=(type:string, extra={})=>Object.assign(new Event(type,{cancelable:true}),{button:0,buttons:1,clientX:10,clientY:20,detail:1,...extra});
node.dispatchEvent(ev('mousedown'));
callback?.();
win.dispatchEvent(ev('mouseup',{buttons:0}));
const heldClick=ev('click'); node.dispatchEvent(heldClick);
ok(holds===1 && heldClick.defaultPrevented && !drags,'hold enters selection without playing');
node.dispatchEvent(ev('mousedown'));
win.dispatchEvent(ev('mousemove',{clientY:44}));
ok(callback===undefined && drags===1 && aims===1,'movement starts drag, cancels hold');
win.dispatchEvent(ev('mouseup',{clientY:44,buttons:0}));
const dragClick=ev('click'); node.dispatchEvent(dragClick);
ok(drops===1 && dragClick.defaultPrevented,'drag drops exactly once');
node.dispatchEvent(ev('mousedown'));
win.dispatchEvent(ev('mouseup',{buttons:0}));
const click=ev('click'); node.dispatchEvent(click);
ok(!click.defaultPrevented && holds===1,'short click remains normal');
node.dispatchEvent(ev('mousedown'));
win.dispatchEvent(ev('mousemove',{clientY:40}));
win.dispatchEvent(ev('keydown',{key:'Escape'}));
win.dispatchEvent(ev('mouseup',{buttons:0}));
ok(drops===1 && cancels>=3,'Escape cancels drag');
// Playlist deliberately leaves hold unclaimed: even a long stationary mouse press may start a drag.
allowHold=false;
node.dispatchEvent(ev('mousedown'));
callback?.();
win.dispatchEvent(ev('mousemove',{clientY:45}));
win.dispatchEvent(ev('mouseup',{clientY:45,buttons:0}));
const lateDragClick=ev('click');node.dispatchEvent(lateDragClick);
ok(drops===2 && lateDragClick.defaultPrevented,'menu selection never consumes a delayed drag');
destroy();
console.log('ok: whole-row hold/drag lifecycle and menu-only selection');
