import { linkMetadataReply, onLinkMetadataPull } from './api';
import { link } from './link.svelte';
import { metadataSnapshot, trackOverride, saveOverride, saveOverrides } from './track-metadata.svelte';
import { artworkSnapshot, compareAndSwapArtwork } from './track-artwork.svelte';
import { BACKUP_FORMAT, BACKUP_VERSION, parseMetadataBackup, MAX_COVER_BYTES, type ArtworkRecord } from './metadata-backup';
import { parsePull, snapshotChunk, syncVideoId, SYNC_MAX_BYTES, encodeChunk, EDIT_MAX_BYTES, parseEditChunk, decodeEditChunk, type EditChunk } from './metadata-sync';

import { canonicalTrack, parseMutation, compareMutation, digestBytes, planBatch } from './metadata-mutation';

type Snapshot = { bytes: Uint8Array<ArrayBuffer>; revision: string; created: number };
const transfers = new Map<string, { request: string; snapshot: Snapshot }>();
let building: Promise<Snapshot> | undefined;
async function buildSnapshot(): Promise<Snapshot> {
    const metadata = metadataSnapshot().filter(r => syncVideoId(r.id)).sort((a,b) => a.id.localeCompare(b.id));
    const artwork: ArtworkRecord[] = [];
    let size = new TextEncoder().encode(JSON.stringify(metadata)).byteLength;
    for (const { id, blob } of (await artworkSnapshot()).sort((a,b) => a.id.localeCompare(b.id))) {
        if (!syncVideoId(id)) continue;
        if (blob.type !== 'image/jpeg' || blob.size > MAX_COVER_BYTES) throw new Error('Invalid artwork');
        size += Math.ceil(blob.size / 3) * 4 + 128;
        if (size > SYNC_MAX_BYTES) throw new Error('Snapshot exceeds 16 MiB');
        artwork.push({id, jpeg: encodeChunk(new Uint8Array(await blob.arrayBuffer()))});
    }
    const clean = parseMetadataBackup({format: BACKUP_FORMAT, version: BACKUP_VERSION,
        exportedAt: 0, metadata, artwork});
    const bytes = new TextEncoder().encode(JSON.stringify(clean));
    if (bytes.length > SYNC_MAX_BYTES) throw new Error('Snapshot exceeds 16 MiB');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const revision = [...digest].map(n => n.toString(16).padStart(2, '0')).join('');
    return {bytes, revision, created: Date.now()};
}
function snapshot() {
    if (!building) building = buildSnapshot().finally(() => { building = undefined; });
    return building;
}
async function answer(from: string, raw: unknown) {
    const a = parsePull(raw);
    // Rust already verifies per-peer read consent at ingress and again before each reply.
    // The reactive UI snapshot can lag a newly toggled permission or a reconnect.
    if (!a) return;
    const reply = (fields: Record<string, unknown>) => linkMetadataReply(from, {kind: 'sync_metadata_reply', v: 1, request: a.request, index: a.index, ...fields});
    try {
        for (const [id, transfer] of transfers) if (Date.now() - transfer.snapshot.created > 10 * 60_000) transfers.delete(id);
        let active = transfers.get(from);
        if (a.index === 0 && active?.request !== a.request) {
            active = {request: a.request, snapshot: await snapshot()};
            transfers.set(from, active);
        }
        if (!active || active.request !== a.request || (a.index > 0 && a.revision !== active.snapshot.revision)) {
            await reply({error: 'restart'}); return;
        }
        const {bytes, revision} = active.snapshot;
        if (a.index === 0 && a.revision === revision) {
            await reply({revision, unchanged: true}); return;
        }
        await reply({revision, ...snapshotChunk(bytes, a.index)});
    } catch (e) {
        console.warn('Metadata snapshot could not be sent', e instanceof Error ? e.name : 'error');
        await reply({error: String(e).includes('16 MiB') ? 'too_large' : 'snapshot_error'}).catch(() => {});
    }
}
type Upload = {request:string; digest:string; total:number; chunks:Uint8Array<ArrayBuffer>[]; size:number; created:number};
const uploads = new Map<string, Upload>();
const completed = new Map<string, {request:string; digest:string; index:number; status:string; created:number}>();
let editQueue: Promise<unknown> = Promise.resolve();
async function acceptEdit(from:string, a:EditChunk) {
    const allowed = () => link.devices.some(d=>d.id===from && d.online && d.metadataShare && d.metadataWrite);
    const reply = (status:string) => linkMetadataReply(from,{kind:'sync_metadata_edit_ack',v:1,request:a.request,digest:a.digest,index:a.index,status});
    if (!allowed()) { await reply('denied'); return; }
    for (const [peer,t] of uploads) if (Date.now()-t.created>600_000) uploads.delete(peer);
    for (const [peer,t] of completed) if (Date.now()-t.created>600_000) completed.delete(peer);
    const done = completed.get(from);
    if (done?.request===a.request && done.digest===a.digest) {
        await reply(a.index < done.index ? 'next' : a.index===done.index ? done.status : 'restart'); return;
    }
    let transfer = uploads.get(from);
    if (a.index===0 && (transfer?.request!==a.request || transfer.digest!==a.digest)) {
        transfer = {request:a.request,digest:a.digest,total:a.total,chunks:[],size:0,created:Date.now()};
        uploads.set(from,transfer);
    }
    if (!transfer || transfer.request!==a.request || transfer.digest!==a.digest || transfer.total!==a.total ||
        a.index>transfer.chunks.length) { await reply('restart'); return; }
    if (a.index<transfer.chunks.length) { await reply('next'); return; }
    let result:string;
    try {
        const bytes=decodeEditChunk(a);
        if (transfer.size+bytes.length>EDIT_MAX_BYTES) throw new Error('Too large');
        transfer.chunks.push(bytes); transfer.size+=bytes.length;
        if (a.index<a.total-1) { await reply('next').catch(()=>{}); return; }
        const all=new Uint8Array(transfer.size); let offset=0;
        for (const chunk of transfer.chunks) { all.set(chunk,offset); offset+=chunk.length; }
        if (await digestBytes(all)!==a.digest) throw new Error('Digest mismatch');
        const mutation=parseMutation(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all)));
        if (!allowed()) result='denied';
        else if (mutation.kind==='tags') {
            const current=canonicalTrack(mutation.id,trackOverride(mutation.id));
            result=compareMutation(current,mutation.base,mutation.value);
            if (result==='write') {
                try { saveOverride(mutation.id,mutation.value??undefined); result='applied'; }
                catch { result='error'; }
            }
        } else if (mutation.kind==='batch') {
            const plan=planBatch(mutation.edits,id=>canonicalTrack(id,trackOverride(id)));
            result=plan.status;
            if (result==='write') {
                try { saveOverrides(plan.writes); result='applied'; }
                catch { result='error'; }
            }
        } else {
            result=await compareAndSwapArtwork(mutation.id,mutation.baseHash,mutation.jpeg,allowed).catch(()=> 'error');
        }
    } catch { result='invalid'; }
    uploads.delete(from);
    // Keep successful ACKs for retransmissions; rejected requests can explicitly retry.
    if (result==='applied') {
        completed.set(from,{request:a.request,digest:a.digest,index:a.index,status:result,created:Date.now()});
        transfers.delete(from);
    }
    await reply(result);
}
export function startMetadataSync() {
    return onLinkMetadataPull(({from, action}) => {
        const edit=parseEditChunk(action);
        if (edit) { editQueue=editQueue.catch(()=>{}).then(()=>acceptEdit(from,edit)).catch(()=>{}); }
        else void answer(from,action);
    });
}
