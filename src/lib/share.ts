import { draftType, isDraft } from "./draft";
import { loadNodeKey, saveNodeKey } from "./drafts-store";
import type { SendNode } from "./iroh/zipreader_iroh";

const CONNECT_TIMEOUT_MS = 30_000;
const TRANSFER_TIMEOUT_MS = 60_000;
const LOCK_NAME = "zipreader-share";
const IROH_MODULE = process.env.NEXT_PUBLIC_IROH_MODULE;
export const MAX_SHARE_BYTES = 16 * 1024 * 1024;

export type ShareErrorKind = "unreachable" | "transfer" | "unsupported";
export class ShareError extends Error {
    constructor(readonly kind: ShareErrorKind, cause?: unknown) {
        super(cause === undefined ? kind : `${kind}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    }
}

export interface RemoteFile {
    name: string;
    size: number;
    hash: string;
}
export interface RemoteListing {
    files: RemoteFile[];
    totalSize: number;
}

export function ticketFromHash(hash: string): string | null {
    const match = /^#?(blob[a-z0-9]{40,})$/i.exec(hash.trim());
    return match ? match[1].toLowerCase() : null;
}

export function shareLink(page: string, ticket: string): string {
    const url = new URL(page);
    url.pathname = url.pathname.replace(/preview\/(?:files\/|draft\/)?$/, "shared/");
    url.search = "";
    url.hash = ticket;
    return url.href;
}

export function pickFile(listing: RemoteListing): RemoteFile {
    const file = listing.files.find((f) => isDraft(f.name));
    if (!file)
        throw new ShareError("unsupported");
    if (listing.totalSize > MAX_SHARE_BYTES)
        throw new ShareError("transfer");
    return file;
}

type IrohModule = typeof import("./iroh/zipreader_iroh");
let loaded: Promise<IrohModule> | undefined;
function loadIroh(): Promise<IrohModule> {
    loaded ??= (async () => {
        if (!IROH_MODULE)
            throw new Error("the iroh module is not built");
        const iroh: IrohModule = await import(/* webpackIgnore: true */ IROH_MODULE);
        await iroh.default();
        return iroh;
    })();
    loaded.catch(() => {
        loaded = undefined;
    });
    return loaded;
}

type TransferListener = (root: string) => void;
const listeners = new Set<TransferListener>();
export function onTransfer(listener: TransferListener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function holdLock(): Promise<void> {
    if (!navigator.locks)
        return Promise.resolve();
    return new Promise((resolve) => {
        void navigator.locks.request(LOCK_NAME, () => {
            resolve();
            return new Promise<void>(() => { });
        });
    });
}

let serving: Promise<{ iroh: IrohModule; node: SendNode }> | undefined;
function serveNode() {
    serving ??= (async () => {
        const iroh = await loadIroh();
        await holdLock();
        const key = await loadNodeKey();
        const node = await iroh.SendNode.spawn(key ?? null, (event: { kind: string; root: string }) => {
            if (event.kind === "done")
                listeners.forEach((listener) => listener(event.root));
        });
        if (!key)
            await saveNodeKey(node.secret_key());
        return { iroh, node };
    })();
    serving.catch(() => {
        serving = undefined;
    });
    return serving;
}

let receiving: Promise<SendNode> | undefined;
function receiveNode(): Promise<SendNode> {
    receiving ??= (async () => (await loadIroh()).SendNode.spawn(null, () => { }))();
    receiving.catch(() => {
        receiving = undefined;
    });
    return receiving;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("timeout")), ms);
        promise.then(resolve, reject).finally(() => clearTimeout(timer));
    });
}

const baseName = (name: string): string => name.split(/[\\/]/).pop() || "draft.md";

export async function shareFile(name: string, data: ArrayBuffer): Promise<{ ticket: string; root: string; stop: () => void }> {
    if (data.byteLength > MAX_SHARE_BYTES)
        throw new Error("the file is too large to share");
    const { iroh, node } = await serveNode();
    const hash = await node.import_blob(new Uint8Array(data));
    const ticket = await withTimeout(node.create_share([baseName(name)], [hash]), CONNECT_TIMEOUT_MS);
    const root = iroh.SendNode.ticket_hash(ticket);
    return { ticket, root, stop: () => node.stop_share(root) };
}

export async function receiveFile(ticket: string): Promise<File> {
    let node: SendNode;
    let listing: RemoteListing;
    try {
        node = await receiveNode();
        listing = await withTimeout(node.peek(ticket) as Promise<RemoteListing>, CONNECT_TIMEOUT_MS);
    }
    catch (e) {
        throw new ShareError("unreachable", e);
    }
    const file = pickFile(listing);
    try {
        await withTimeout(node.download(ticket, () => { }), TRANSFER_TIMEOUT_MS);
        const parts: BlobPart[] = [];
        await node.read_file(file.hash, (chunk: Uint8Array<ArrayBuffer>) => parts.push(chunk));
        return new File(parts, baseName(file.name), { type: draftType(file.name) });
    }
    catch (e) {
        throw new ShareError("transfer", e);
    }
}
