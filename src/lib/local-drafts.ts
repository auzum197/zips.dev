"use client";
import { useEffect, useSyncExternalStore } from "react";
import type { Draft } from "./draft";
import { deleteDraft, getDraft, listDrafts, newDraftId, putDraft, type DraftRecord } from "./drafts-store";
import { onTransfer, shareFile, shareLink } from "./share";

export interface LocalDraft {
    id: string;
    name: string;
    title: string;
    saved: number;
    shared: boolean;
    link: string | null;
    busy: boolean;
    failed: boolean;
    readers: number;
}

let rows: LocalDraft[] | null = null;
let started: Promise<void> | undefined;
const subscribers = new Set<() => void>();
const stops = new Map<string, () => void>();
const roots = new Map<string, string>();
const rendered = new Map<string, Draft>();

const notify = () => subscribers.forEach((f) => f());
const subscribe = (f: () => void) => {
    subscribers.add(f);
    return () => subscribers.delete(f);
};
const toRow = ({ id, name, title, saved, shared }: DraftRecord): LocalDraft => ({ id, name, title, saved, shared, link: null, busy: false, failed: false, readers: 0 });

function patch(id: string, change: Partial<LocalDraft> | ((row: LocalDraft) => Partial<LocalDraft>)) {
    if (!rows)
        return;
    rows = rows.map((row) => (row.id === id ? { ...row, ...(typeof change === "function" ? change(row) : change) } : row));
    notify();
}

async function store(id: string, shared: boolean) {
    const record = await getDraft(id);
    if (record)
        await putDraft({ ...record, shared });
}

async function serve(id: string) {
    patch(id, { shared: true, busy: true, failed: false });
    try {
        const record = await getDraft(id);
        if (!record)
            return;
        const { ticket, root, stop } = await shareFile(record.name, record.data);
        if (!rows?.find((row) => row.id === id)?.shared) {
            stop();
            return;
        }
        stops.set(id, stop);
        roots.set(root, id);
        patch(id, { busy: false, link: shareLink(location.href, ticket) });
    }
    catch (e) {
        console.error(e);
        await store(id, false).catch(() => { });
        patch(id, { shared: false, busy: false, failed: true, link: null });
    }
}

export function loadDrafts(): Promise<void> {
    started ??= (async () => {
        let all: DraftRecord[] = [];
        try {
            all = await listDrafts();
        }
        catch (e) {
            console.error(e);
        }
        rows = all.map(toRow);
        notify();
        onTransfer((root) => {
            const id = roots.get(root);
            if (id)
                patch(id, (row) => ({ readers: row.readers + 1 }));
        });
        for (const record of all)
            if (record.shared)
                void serve(record.id);
    })();
    return started;
}

export function useLocalDrafts(): LocalDraft[] | null {
    useEffect(() => {
        void loadDrafts();
    }, []);
    return useSyncExternalStore(subscribe, () => rows, () => null);
}

export async function addDraft(file: File, draft: Draft): Promise<string> {
    await loadDrafts();
    const record: DraftRecord = { id: newDraftId(), name: file.name, title: draft.zip.title, saved: Date.now(), shared: false, data: await file.arrayBuffer() };
    await putDraft(record);
    rendered.set(record.id, draft);
    rows = [toRow(record), ...(rows ?? [])];
    notify();
    return record.id;
}

export const renderedDraft = (id: string): Draft | undefined => rendered.get(id);

export async function removeDraft(id: string): Promise<void> {
    stops.get(id)?.();
    stops.delete(id);
    rendered.delete(id);
    await deleteDraft(id);
    rows = (rows ?? []).filter((row) => row.id !== id);
    notify();
}

export async function setShared(id: string, shared: boolean): Promise<void> {
    await store(id, shared);
    if (shared) {
        await serve(id);
        return;
    }
    stops.get(id)?.();
    stops.delete(id);
    patch(id, { shared: false, busy: false, failed: false, link: null, readers: 0 });
}

export async function stopAll(): Promise<void> {
    for (const row of rows ?? [])
        if (row.shared)
            await setShared(row.id, false);
}
