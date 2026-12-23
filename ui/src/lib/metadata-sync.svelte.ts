import { linkMetadataReply, onLinkMetadataPull } from './api';
import { link } from './link.svelte';
import { metadataSnapshot } from './track-metadata.svelte';
import { artworkSnapshot } from './track-artwork.svelte';
import { BACKUP_FORMAT, BACKUP_VERSION, parseMetadataBackup, MAX_COVER_BYTES, type ArtworkRecord } from './metadata-backup';
import { parsePull, snapshotChunk, syncVideoId, SYNC_MAX_BYTES, encodeChunk } from './metadata-sync';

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
    if (!a || !link.devices.some(d => d.id === from && d.online && d.metadataShare)) return;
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
        await reply({error: String(e).includes('16 MiB') ? 'too_large' : 'unavailable'}).catch(() => {});
    }
}
export function startMetadataSync() {
    return onLinkMetadataPull(({from, action}) => { void answer(from, action); });
}
