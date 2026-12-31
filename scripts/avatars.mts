import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import { mapPool } from "./github.mjs";

export function avatarKey(author: string): string | null {
    const trimmed = author.trim();
    return /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(trimmed) ? trimmed.toLowerCase() : null;
}

export function readAuthorsMap(root: string): Record<string, string> {
    const file = path.join(root, "data", "authors.yaml");
    if (!fs.existsSync(file))
        return {};
    const doc = yaml.load(fs.readFileSync(file, "utf8")) as { authors?: Record<string, string> } | null;
    return doc?.authors ?? {};
}

export function readAuthorLogins(root: string): string[] {
    return Object.values(readAuthorsMap(root)).filter(Boolean);
}

export interface AvatarSyncOptions {
    dir: string;
    manifestPath?: string;
    authors?: Record<string, string>;
    force?: boolean;
    concurrency?: number;
    fetchAvatar?: (login: string) => Promise<Buffer | null>;
}

export interface AvatarSyncResult {
    fetched: number;
    reused: number;
    removed: number;
    failed: number;
    changed: boolean;
}

async function defaultFetchAvatar(login: string): Promise<Buffer | null> {
    const url = `https://github.com/${encodeURIComponent(login)}.png?size=96`;
    const res = await fetch(url, {
        headers: { "User-Agent": "zipreader-sync" },
        signal: AbortSignal.timeout(15000),
    });
    if (!res.ok)
        return null;
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.startsWith("image/"))
        return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 0 ? buf : null;
}

export async function syncAvatars(logins: Iterable<string>, options: AvatarSyncOptions): Promise<AvatarSyncResult> {
    const { dir, manifestPath, authors, force = false, concurrency = 8, fetchAvatar = defaultFetchAvatar } = options;
    fs.mkdirSync(dir, { recursive: true });
    const wanted = new Map<string, string>();
    for (const login of logins) {
        const key = avatarKey(login);
        if (key && !wanted.has(key))
            wanted.set(key, login.trim());
    }
    let fetched = 0;
    let reused = 0;
    let removed = 0;
    let failed = 0;
    let changed = false;
    const entries = [...wanted.entries()];
    await mapPool(entries, concurrency, async ([key, login]) => {
        const target = path.join(dir, `${key}.png`);
        if (!force && fs.existsSync(target) && fs.statSync(target).size > 0) {
            reused++;
            return;
        }
        try {
            const buf = await fetchAvatar(login);
            if (!buf) {
                failed++;
                return;
            }
            const prev = fs.existsSync(target) ? fs.readFileSync(target) : null;
            if (!prev || !prev.equals(buf)) {
                fs.writeFileSync(target, buf);
                changed = true;
            }
            fetched++;
        }
        catch {
            failed++;
        }
    });
    for (const file of fs.readdirSync(dir)) {
        if (!file.endsWith(".png"))
            continue;
        const key = file.slice(0, -4);
        if (!wanted.has(key)) {
            fs.unlinkSync(path.join(dir, file));
            removed++;
            changed = true;
        }
    }
    if (manifestPath) {
        const avatars = fs.readdirSync(dir)
            .filter((f) => f.endsWith(".png"))
            .map((f) => f.slice(0, -4))
            .sort();
        const nextManifest = JSON.stringify({ authors: authors ?? {}, avatars }, null, 2) + "\n";
        const prevManifest = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath, "utf8") : null;
        if (prevManifest !== nextManifest) {
            fs.writeFileSync(manifestPath, nextManifest);
            changed = true;
        }
    }
    return { fetched, reused, removed, failed, changed };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
    const readPrAuthors = (file: string): string[] => {
        const p = path.join(root, "content", file);
        if (!fs.existsSync(p))
            return [];
        const data = JSON.parse(fs.readFileSync(p, "utf8")) as { prs?: Array<{ author?: string | null }> };
        return (data.prs ?? []).map((pr) => pr.author).filter((a): a is string => Boolean(a));
    };
    const authorsMap = readAuthorsMap(root);
    const authors = [...readPrAuthors("prs.json"), ...readPrAuthors("external.json"), ...Object.values(authorsMap)];
    const force = process.env.SYNC_FORCE_FULL === "true" || process.argv.includes("--force");
    const result = await syncAvatars(authors, {
        dir: path.join(root, "public", "avatars"),
        manifestPath: path.join(root, "src", "lib", "avatars-manifest.json"),
        authors: authorsMap,
        force,
    });
    console.log(`avatars: ${result.fetched} fetched, ${result.reused} reused, ${result.removed} removed, ${result.failed} failed`);
}
