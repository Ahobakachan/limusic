import { BACKUP_FORMAT, BACKUP_VERSION, parseMetadataBackup, decodeCover } from './metadata-backup.ts';
import { type TrackOverride } from './track-metadata.ts';
import { syncVideoId } from './metadata-sync.ts';

export type TagsMutation = {kind:'tags'; id:string; base:TrackOverride|null; value:TrackOverride|null};
export type MetadataMutation =
    | TagsMutation
    | {kind:'batch'; id:string; edits:TagsMutation[]}
    | {kind:'artwork'; id:string; baseHash:string|null; jpeg:string|null};
const object = (v:unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Kotlin serializes optional fields as null; canonicalize using the same allowlist as backup import. */
export function canonicalTrack(id:string, v:unknown): TrackOverride|null {
    if (v === null || v === undefined) return null;
    if (!object(v)) throw new Error('Invalid track override');
    const clean = Object.fromEntries(Object.entries(v).filter(([,x]) => x !== null));
    if (Array.isArray(clean.artistCredits)) clean.artistCredits = clean.artistCredits.map(c =>
        object(c) ? Object.fromEntries(Object.entries(c).filter(([,x]) => x !== null)) : c);
    return parseMetadataBackup({format:BACKUP_FORMAT,version:BACKUP_VERSION,exportedAt:0,
        metadata:[{id,value:clean}],artwork:[]}).metadata[0].value;
}
export function parseMutation(raw:unknown): MetadataMutation {
    if (!object(raw) || typeof raw.id !== 'string' || !syncVideoId(raw.id)) throw new Error('Invalid video id');
    const id = raw.id;
    if (raw.kind === 'batch') {
        if (!Array.isArray(raw.edits) || raw.edits.length < 1 || raw.edits.length > 100 ||
            raw.edits.some(e => !object(e) || e.kind !== 'tags')) throw new Error('Invalid batch');
        const edits = raw.edits.map(e => parseMutation(e) as TagsMutation);
        if (edits[0].id !== id || new Set(edits.map(e => e.id)).size !== edits.length) throw new Error('Duplicate or mismatched batch ID');
        return {kind:'batch',id,edits};
    }
    if (raw.kind === 'tags' && Object.hasOwn(raw,'base') && Object.hasOwn(raw,'value')) {
        const base = canonicalTrack(id,raw.base), value = canonicalTrack(id,raw.value);
        if (value && !value.title.trim()) throw new Error('Title required');
        return {kind:'tags',id,base,value};
    }
    if (raw.kind === 'artwork' && (raw.baseHash === null || typeof raw.baseHash === 'string' && /^[a-f0-9]{64}$/.test(raw.baseHash)) &&
        (raw.jpeg === null || typeof raw.jpeg === 'string')) {
        if (raw.jpeg !== null) decodeCover(raw.jpeg);
        return {kind:'artwork',id,baseHash:raw.baseHash,jpeg:raw.jpeg};
    }
    throw new Error('Invalid metadata mutation');
}
/** A retry after a lost ACK is a success if the requested value is already present. */
export function compareMutation<T>(current:T,base:T,value:T): 'applied'|'conflict'|'write' {
    const same = (a:T,b:T) => JSON.stringify(a) === JSON.stringify(b);
    return same(current,value) ? 'applied' : same(current,base) ? 'write' : 'conflict';
}
/** Validate every base before writing anything. A partial lost ACK can safely retry. */
export function planBatch(edits: TagsMutation[], current: (id:string) => TrackOverride|null):
    {status:'conflict'|'applied'|'write'; writes:[string,TrackOverride|undefined][]} {
    const writes:[string,TrackOverride|undefined][]=[];
    for (const edit of edits) {
        const status=compareMutation(current(edit.id),edit.base,edit.value);
        if (status==='conflict') return {status:'conflict',writes:[]};
        if (status==='write') writes.push([edit.id,edit.value??undefined]);
    }
    return {status:writes.length?'write':'applied',writes};
}
export async function digestBytes(bytes:Uint8Array<ArrayBuffer>):Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    return [...digest].map(n=>n.toString(16).padStart(2,'0')).join('');
}
