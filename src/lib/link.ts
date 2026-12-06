import { draftType, isDraft, renderDraft, type Draft, type DraftLinks } from "./draft";

export const LINK_PARAM = "url";
export const MAX_LINK_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20_000;
const PROBE_TIMEOUT_MS = 8_000;
const READY_MS = 60_000;

export type LinkErrorKind = "unsupported" | "notFound" | "blocked" | "tooLarge" | "offline";
export class LinkError extends Error {
    constructor(readonly kind: LinkErrorKind, cause?: unknown) {
        super(cause === undefined ? kind : `${kind}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    }
}

export interface LinkSource {
    given: string;
    url: string;
    name: string;
}

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;

function parse(text: string): URL | null {
    const given = text.trim();
    if (!given || /\s/.test(given))
        return null;
    const withScheme = /^https?:\/\//i.test(given) ? given : /^[a-z0-9-]+(\.[a-z0-9-]+)+\/\S/i.test(given) ? `https://${given}` : null;
    if (!withScheme)
        return null;
    try {
        const url = new URL(withScheme);
        if (url.username || url.password)
            return null;
        if (url.protocol === "http:" && !LOCAL.test(url.hostname))
            url.protocol = "https:";
        return url;
    }
    catch {
        return null;
    }
}

export const isLink = (text: string): boolean => parse(text) !== null;

function rawUrl(url: URL): string {
    const page = /^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/.exec(url.pathname);
    if (/^(www\.)?github\.com$/i.test(url.hostname) && page)
        return `https://raw.githubusercontent.com/${page[1]}/${page[2]}/${page[3]}`;
    const raw = new URL(url);
    raw.hash = "";
    return raw.href;
}

export function linkSource(text: string): LinkSource {
    const url = parse(text);
    if (!url)
        throw new LinkError("unsupported");
    let name: string;
    try {
        name = decodeURIComponent(url.pathname.split("/").pop() ?? "");
    }
    catch {
        throw new LinkError("unsupported");
    }
    if (!isDraft(name))
        throw new LinkError("unsupported");
    return { given: url.href, url: rawUrl(url), name };
}

export function linkAddress(given: string): string {
    return `/preview/draft/?${LINK_PARAM}=${encodeURIComponent(given).replace(/%3A/gi, ":").replace(/%2F/gi, "/")}`;
}

const options: RequestInit = { credentials: "omit", referrerPolicy: "no-referrer" };

async function answers(url: string): Promise<boolean> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), PROBE_TIMEOUT_MS);
    try {
        await fetch(url, { ...options, mode: "no-cors", signal: abort.signal });
        return true;
    }
    catch {
        return false;
    }
    finally {
        clearTimeout(timer);
        abort.abort();
    }
}

export async function fetchLink(source: LinkSource): Promise<File> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), FETCH_TIMEOUT_MS);
    try {
        let response: Response;
        try {
            response = await fetch(source.url, { ...options, signal: abort.signal });
        }
        catch (e) {
            throw new LinkError(!abort.signal.aborted && (await answers(source.url)) ? "blocked" : "offline", e);
        }
        if (!response.ok)
            throw new LinkError("notFound", response.status);
        if (/^(text\/html|application\/xhtml)/i.test(response.headers.get("content-type") ?? ""))
            throw new LinkError("unsupported");
        if (Number(response.headers.get("content-length")) > MAX_LINK_BYTES)
            throw new LinkError("tooLarge");
        const parts: BlobPart[] = [];
        let size = 0;
        const reader = response.body?.getReader();
        try {
            for (;;) {
                const chunk = await reader?.read();
                if (!chunk || chunk.done)
                    break;
                size += chunk.value.byteLength;
                if (size > MAX_LINK_BYTES)
                    throw new LinkError("tooLarge");
                parts.push(chunk.value);
            }
        }
        catch (e) {
            throw e instanceof LinkError ? e : new LinkError("offline", e);
        }
        return new File(parts, source.name, { type: draftType(source.name) });
    }
    finally {
        clearTimeout(timer);
        abort.abort();
    }
}

let ready: { url: string; draft: Draft; at: number } | undefined;

export async function loadLink(source: LinkSource, links: DraftLinks): Promise<Draft> {
    if (ready && ready.url === source.url && Date.now() - ready.at < READY_MS)
        return ready.draft;
    const file = await fetchLink(source);
    const draft = await renderDraft(file.name, await file.text(), links);
    ready = { url: source.url, draft, at: Date.now() };
    return draft;
}
