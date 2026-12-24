// Device Link transport v1: bounded, receiver-driven chunks; no relay persistence or new server.
export const SYNC_CHUNK = 48 * 1024;
export const SYNC_MAX_BYTES = 16 * 1024 * 1024;
export const SYNC_MAX_CHUNKS = Math.ceil(SYNC_MAX_BYTES / SYNC_CHUNK);
export const syncVideoId = (id: string) => /^[A-Za-z0-9_-]{11}$/.test(id);
export type MetadataPull = { kind: 'sync_metadata_pull'; v: 1; request: string; revision: string; index: number };
export function parsePull(input: unknown): MetadataPull | undefined {
    if (!input || typeof input !== 'object') return;
    const a = input as Record<string, unknown>;
    if (a.kind !== 'sync_metadata_pull' || a.v !== 1 ||
        typeof a.request !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(a.request) ||
        typeof a.revision !== 'string' || !/^(?:[a-f0-9]{64})?$/.test(a.revision) ||
        typeof a.index !== 'number' || !Number.isInteger(a.index) || a.index < 0 ||
        a.index >= SYNC_MAX_CHUNKS || (a.index !== 0 && !a.revision)) return;
    return a as MetadataPull;
}
export function encodeChunk(bytes: Uint8Array): string {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
}
export function snapshotChunk(bytes: Uint8Array, index: number) {
    const total = Math.ceil(bytes.length / SYNC_CHUNK);
    if (!total || total > SYNC_MAX_CHUNKS || index < 0 || index >= total) throw new Error('Invalid snapshot chunk');
    return { total, chunk: encodeChunk(bytes.subarray(index * SYNC_CHUNK, (index + 1) * SYNC_CHUNK)) };
}

export const EDIT_MAX_BYTES = 4 * 1024 * 1024;
export const EDIT_MAX_CHUNKS = Math.ceil(EDIT_MAX_BYTES / SYNC_CHUNK);
export type EditChunk = {kind: 'sync_metadata_edit'; v: 1; request: string; digest: string; index: number; total: number; chunk: string};
export function parseEditChunk(input: unknown): EditChunk | undefined {
    if (!input || typeof input !== 'object') return;
    const a = input as Record<string, unknown>;
    if (a.kind !== 'sync_metadata_edit' || a.v !== 1 ||
        typeof a.request !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(a.request) ||
        typeof a.digest !== 'string' || !/^[a-f0-9]{64}$/.test(a.digest) ||
        typeof a.index !== 'number' || !Number.isInteger(a.index) || a.index < 0 ||
        typeof a.total !== 'number' || !Number.isInteger(a.total) || a.total < 1 || a.total > EDIT_MAX_CHUNKS ||
        a.index >= a.total || typeof a.chunk !== 'string' || a.chunk.length > SYNC_CHUNK * 4 / 3 ||
        a.chunk.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(a.chunk)) return;
    return a as EditChunk;
}
export function decodeEditChunk(packet: EditChunk): Uint8Array<ArrayBuffer> {
    const bytes = Uint8Array.from(atob(packet.chunk), c => c.charCodeAt(0));
    if (!bytes.length || bytes.length > SYNC_CHUNK || (packet.index < packet.total - 1 && bytes.length !== SYNC_CHUNK))
        throw new Error('Invalid edit chunk length');
    return bytes;
}
