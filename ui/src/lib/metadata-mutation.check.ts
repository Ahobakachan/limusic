import { canonicalTrack, compareMutation, parseMutation, digestBytes } from './metadata-mutation.ts';
import { EDIT_MAX_CHUNKS, SYNC_CHUNK, encodeChunk, parseEditChunk, decodeEditChunk } from './metadata-sync.ts';
const assert = {
    equal(a:unknown,b:unknown) { if (a!==b) throw new Error('not equal: '+String(a)+' / '+String(b)); },
    deepEqual(a:unknown,b:unknown) { if (JSON.stringify(a)!==JSON.stringify(b)) throw new Error('not deeply equal'); },
    throws(fn:()=>unknown) { let failed=false; try { fn(); } catch { failed=true; } if (!failed) throw new Error('expected rejection'); }
};
const id='abcdefghijk';
const base={title:'Old',artists:'A',artistCredits:[{text:'A',id:null}],album:null,year:null,lyrics:null};
const clean=canonicalTrack(id,base)!;
assert.deepEqual(clean,{title:'Old',artists:'A',artistCredits:[{text:'A'}]});
const revision={...clean,title:'Updated'};
assert.equal(compareMutation(clean,clean,revision),'write');
assert.equal(compareMutation(revision,clean,revision),'applied');
assert.equal(compareMutation({...clean,title:'Newer PC'},clean,revision),'conflict');
assert.equal(compareMutation(clean,clean,null),'write');
assert.throws(()=>parseMutation({kind:'tags',id:'local/something',base:null,value:clean}));
assert.throws(()=>parseMutation({kind:'artwork',id,baseHash:null,jpeg:'abc'}));
assert.deepEqual(parseMutation({kind:'tags',id,base,value:revision}),{kind:'tags',id,base:clean,value:revision});
const bytes=new Uint8Array(SYNC_CHUNK); bytes[11]=9;
const digest=await digestBytes(bytes);
const raw={kind:'sync_metadata_edit',v:1,request:'abc',digest,index:0,total:2,chunk:encodeChunk(bytes)};
assert.deepEqual(decodeEditChunk(parseEditChunk(raw)!),bytes);
assert.equal(parseEditChunk({...raw,total:EDIT_MAX_CHUNKS+1}),undefined);
assert.throws(()=>decodeEditChunk(parseEditChunk({...raw,chunk:'YWJjZA=='})!));
console.log('ok: reverse sync validation, compare-and-swap and chunk bounds');
