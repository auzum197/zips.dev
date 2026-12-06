export interface DraftRecord {
    id: string;
    name: string;
    title: string;
    saved: number;
    shared: boolean;
    file: Blob;
}

const DB_NAME = "zipreader-preview";
const DRAFTS = "drafts";
const KV = "kv";
const NODE_KEY = "node-key";

let opened: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
    opened ??= new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore(DRAFTS, { keyPath: "id" });
            request.result.createObjectStore(KV);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
    return opened;
}

async function run<T>(store: string, mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await open();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const request = op(tx.objectStore(store));
        tx.oncomplete = () => resolve(request.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
    });
}

export async function listDrafts(): Promise<DraftRecord[]> {
    const all = await run<DraftRecord[]>(DRAFTS, "readonly", (s) => s.getAll());
    return all.sort((a, b) => b.saved - a.saved);
}

export function getDraft(id: string): Promise<DraftRecord | undefined> {
    return run<DraftRecord | undefined>(DRAFTS, "readonly", (s) => s.get(id));
}

export async function putDraft(draft: DraftRecord): Promise<void> {
    await run(DRAFTS, "readwrite", (s) => s.put(draft));
}

export async function deleteDraft(id: string): Promise<void> {
    await run(DRAFTS, "readwrite", (s) => s.delete(id));
}

export function loadNodeKey(): Promise<Uint8Array | undefined> {
    return run<Uint8Array | undefined>(KV, "readonly", (s) => s.get(NODE_KEY));
}

export async function saveNodeKey(key: Uint8Array): Promise<void> {
    await run(KV, "readwrite", (s) => s.put(key, NODE_KEY));
}

export function newDraftId(): string {
    return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
}
