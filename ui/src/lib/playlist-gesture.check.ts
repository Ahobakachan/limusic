import { PLAYLIST_ROW_MIME } from './dnd.ts';
import { playlistGesture } from './playlist-gesture.ts';
function ok(value: boolean, why: string) { if (!value) throw new Error(why); }
class FakeElement extends EventTarget {
	dataset = { playlistIndex: '12' };
	draggable = false;
	captured = false;
	setPointerCapture() { this.captured = true; }
	hasPointerCapture() { return this.captured; }
	releasePointerCapture() { this.captured = false; }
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
const ev=(type:string, extra={})=>Object.assign(new Event(type,{cancelable:true}),{button:0,buttons:1,pointerId:1,isPrimary:true,clientX:10,clientY:20,detail:1,...extra});
node.dispatchEvent(ev('pointerdown'));
callback?.();
win.dispatchEvent(ev('pointerup',{buttons:0}));
const heldClick=ev('click'); node.dispatchEvent(heldClick);
ok(holds===1 && heldClick.defaultPrevented && !drags,'hold enters selection without playing');
node.dispatchEvent(ev('pointerdown'));
win.dispatchEvent(ev('pointermove',{clientY:44}));
ok(node.captured && callback===undefined && drags===1 && aims===1,'movement starts drag, cancels hold');
win.dispatchEvent(ev('pointerup',{clientY:44,buttons:0}));
const dragClick=ev('click'); node.dispatchEvent(dragClick);
ok(!node.captured && drops===1 && dragClick.defaultPrevented,'drag drops exactly once');
node.dispatchEvent(ev('pointerdown'));
win.dispatchEvent(ev('pointerup',{buttons:0}));
const click=ev('click'); node.dispatchEvent(click);
ok(!click.defaultPrevented && holds===1,'short click remains normal');
node.dispatchEvent(ev('pointerdown'));
win.dispatchEvent(ev('pointermove',{clientY:40}));
win.dispatchEvent(ev('keydown',{key:'Escape'}));
win.dispatchEvent(ev('pointerup',{buttons:0}));
ok(drops===1 && cancels>=3,'Escape cancels drag');
// Playlist deliberately leaves hold unclaimed: even a long stationary mouse press may start a drag.
allowHold=false;
node.dispatchEvent(ev('pointerdown'));
callback?.();
win.dispatchEvent(ev('pointermove',{clientY:45}));
win.dispatchEvent(ev('pointerup',{clientY:45,buttons:0}));
const lateDragClick=ev('click');node.dispatchEvent(lateDragClick);
ok(drops===2 && lateDragClick.defaultPrevented,'menu selection never consumes a delayed drag');
// Single track uses native dragstart/dragover/drop, and never starts the mouse path.
node.draggable=true;
allowHold=true;
node.dispatchEvent(ev('pointerdown'));
ok(!!callback,'native row arms a hold timer');
callback?.();
const blockedDrag=ev('dragstart');
node.dispatchEvent(blockedDrag);
win.dispatchEvent(ev('mouseup',{buttons:0}));
const nativeHeldClick=ev('click');node.dispatchEvent(nativeHeldClick);
ok(holds===2 && blockedDrag.defaultPrevented && nativeHeldClick.defaultPrevented,'native hold enters selection and prevents play/drag');
node.dispatchEvent(ev('pointerdown'));
win.dispatchEvent(ev('mouseup',{buttons:0}));
const nativeClick=ev('click');node.dispatchEvent(nativeClick);
ok(!callback && !nativeClick.defaultPrevented,'native short click plays normally');
Object.assign(globalThis, {document:{elementFromPoint:()=>null}});
const transfer = {types: [] as string[], setData(type:string,_value:string){this.types.push(type);}, effectAllowed:'', dropEffect:''};
node.dispatchEvent(ev('pointerdown'));
win.dispatchEvent(ev('mousemove',{clientY:45}));
ok(!callback && drags===3,'native press does not start the group mouse path');
node.dispatchEvent(ev('dragstart',{dataTransfer:transfer}));
ok(drags===4 && transfer.types.includes(PLAYLIST_ROW_MIME),'single row enters native drag');
const over=ev('dragover',{dataTransfer:transfer,clientY:55});
win.dispatchEvent(over);
ok(over.defaultPrevented && transfer.dropEffect==='move','native target accepts drag');
win.dispatchEvent(ev('drop',{dataTransfer:transfer,clientY:55}));
win.dispatchEvent(ev('dragend'));
ok(drops===3,'native release submits exactly one move');
node.dispatchEvent(ev('pointerdown'));
node.dispatchEvent(ev('dragstart',{dataTransfer:transfer}));
win.dispatchEvent(ev('dragend'));
ok(drops===3,'cancelled native drag writes nothing');
// A virtual row can disappear during autoscroll. The stable container retains capture;
 // cancellation must remove capture and dimming without dropping.
node.draggable=false;
const beforeCancel=cancels;
node.dispatchEvent(ev('pointerdown'));
win.dispatchEvent(ev('pointermove',{clientY:45}));
ok(node.captured,'group capture survives source row removal');
node.dispatchEvent(ev('lostpointercapture'));
ok(!node.captured && cancels>beforeCancel && drops===3,'lost capture cancels without a move');
destroy();
console.log('ok: whole-row hold/drag lifecycle and native selection');
