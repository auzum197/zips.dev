import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import { mapPool } from "./github.mjs";

const AVATAR_EXTS = [".png", ".jpg", ".webp", ".gif"] as const;
type AvatarExt = (typeof AVATAR_EXTS)[number];

export function avatarKey(author: string): string | null {
    const trimmed = author.trim();
    return /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(trimmed) ? trimmed.toLowerCase() : null;
}

export function detectImageExt(buf: Buffer, contentType?: string | null): AvatarExt | null {
    if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47)
        return ".png";
    if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
        return ".jpg";
    if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP")
        return ".webp";
    if (buf.length >= 6 && (buf.subarray(0, 6).toString("ascii") === "GIF87a" || buf.subarray(0, 6).toString("ascii") === "GIF89a"))
        return ".gif";
    const ct = (contentType ?? "").toLowerCase();
    if (ct.includes("image/png"))
        return ".png";
    if (ct.includes("image/jpeg") || ct.includes("image/jpg"))
        return ".jpg";
    if (ct.includes("image/webp"))
        return ".webp";
    if (ct.includes("image/gif"))
        return ".gif";
    return null;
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

export interface FetchedAvatar {
    data: Buffer;
    ext: AvatarExt;
}

export interface AvatarSyncOptions {
    dir: string;
    manifestPath?: string;
    authors?: Record<string, string>;
    force?: boolean;
    concurrency?: number;
    fetchAvatar?: (login: string) => Promise<FetchedAvatar | null>;
}

export interface AvatarSyncResult {
    fetched: number;
    reused: number;
    removed: number;
    failed: number;
    changed: boolean;
}

async function defaultFetchAvatar(login: string): Promise<FetchedAvatar | null> {
    const url = `https://github.com/${encodeURIComponent(login)}.png?size=64`;
    const res = await fetch(url, {
        headers: { "User-Agent": "zipreader-sync" },
        signal: AbortSignal.timeout(15000),
    });
    if (!res.ok)
        return null;
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.startsWith("image/"))
        return null;
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length === 0)
        return null;
    const ext = detectImageExt(data, contentType);
    return ext ? { data, ext } : null;
}

function findExistingFile(dir: string, key: string): string | null {
    for (const ext of AVATAR_EXTS) {
        const name = `${key}${ext}`;
        const full = path.join(dir, name);
        if (fs.existsSync(full) && fs.statSync(full).size > 0)
            return name;
    }
    return null;
}

function splitAvatarFilename(file: string): { key: string; ext: AvatarExt } | null {
    for (const ext of AVATAR_EXTS) {
        if (file.endsWith(ext))
            return { key: file.slice(0, -ext.length), ext };
    }
    return null;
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
        const existing = findExistingFile(dir, key);
        if (!force && existing) {
            reused++;
            return;
        }
        try {
            const res = await fetchAvatar(login);
            if (!res) {
                failed++;
                return;
            }
            const targetName = `${key}${res.ext}`;
            const targetPath = path.join(dir, targetName);
            const prev = fs.existsSync(targetPath) ? fs.readFileSync(targetPath) : null;
            if (!prev || !prev.equals(res.data)) {
                fs.writeFileSync(targetPath, res.data);
                changed = true;
            }
            for (const ext of AVATAR_EXTS) {
                if (ext === res.ext)
                    continue;
                const stale = path.join(dir, `${key}${ext}`);
                if (fs.existsSync(stale)) {
                    fs.unlinkSync(stale);
                    changed = true;
                }
            }
            fetched++;
        }
        catch {
            failed++;
        }
    });
    for (const file of fs.readdirSync(dir)) {
        const parsed = splitAvatarFilename(file);
        if (!parsed)
            continue;
        if (!wanted.has(parsed.key)) {
            fs.unlinkSync(path.join(dir, file));
            removed++;
            changed = true;
        }
    }
    if (manifestPath) {
        const avatarEntries: Array<[string, string]> = [];
        for (const file of fs.readdirSync(dir).sort()) {
            const parsed = splitAvatarFilename(file);
            if (!parsed)
                continue;
            const buf = fs.readFileSync(path.join(dir, file));
            const hash = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 8);
            avatarEntries.push([parsed.key, `/avatars/${file}?v=${hash}`]);
        }
        const avatars = Object.fromEntries(avatarEntries);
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
