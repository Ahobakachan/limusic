import { parsePull, snapshotChunk, SYNC_CHUNK, SYNC_MAX_CHUNKS, syncVideoId } from './metadata-sync.ts';
function ok(v: unknown) { if (!v) throw new Error('assertion failed'); }
const assert = {ok, equal: (a: unknown,b: unknown) => ok(a === b), throws: (fn:()=>unknown) => {
    let threw = false; try { fn(); } catch { threw = true; } ok(threw);
}};
const request = {kind:'sync_metadata_pull', v:1, request:'req_1', revision:'', index:0};
assert.ok(parsePull(request));
assert.equal(parsePull({...request,index:1}), undefined);
assert.equal(parsePull({...request,index:SYNC_MAX_CHUNKS}), undefined);
assert.equal(parsePull({...request,request:'../file'}), undefined);
assert.equal(parsePull({...request,revision:'bad'}), undefined);
assert.ok(parsePull({...request,revision:'a'.repeat(64),index:1}));
assert.equal(syncVideoId('dQw4w9WgXcQ'), true);
assert.equal(syncVideoId('LOCAL:/private/file.mp3'), false);
const bytes = new TextEncoder().encode('🎵'.repeat(SYNC_CHUNK));
const result = Array.from({length: Math.ceil(bytes.length / SYNC_CHUNK)}, (_, i) => snapshotChunk(bytes,i));
assert.equal(result[0].total, result.length);
const reassembled = Uint8Array.from(result.map(x => atob(x.chunk)).join(''), c => c.charCodeAt(0));
assert.equal(new TextDecoder().decode(reassembled), new TextDecoder().decode(bytes));
assert.ok(result.every(x => x.chunk.length < 96*1024));
assert.throws(() => snapshotChunk(bytes, result.length));
console.log('ok: sync request validation and bounded chunks preserve UTF-8 bytes');
