#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import { upstreamRefs, type LinkContext } from "../src/lib/links";
import { loadEnv } from "./env.mjs";
import { readAuthorsMap, syncAvatars } from "./avatars.mjs";
import { createGitHubClient, GITHUB_CONCURRENCY, mapPool } from "./github.mjs";
import { splitDiff } from "./patches.mjs";
import { DOC_RE, bodyHash, docSlug, entryFiles, isOpenPull, matchUpstream, noDocumentLeft, type UpstreamDoc } from "./watched.mjs";
import { RenderError, documentFields, extractHeadings, normalizeStatus, one, parseHeader, renderDocument, stripTags, wordCount, type Heading, type MetaValue, type RenderedDocument } from "../src/lib/render";
import { docutilsRst, docutilsVersion } from "./render-docutils.mjs";
import { shikiAll } from "./render-shiki.mjs";

const errMessage = (e: unknown): string => String((e as { message?: unknown }).message ?? e);

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const VENDOR = path.join(ROOT, "vendor", "zips");
const ZIPS_DIR = path.join(VENDOR, "zips");
const CONTENT = path.join(ROOT, "content");
const RENDERED = path.join(CONTENT, "rendered");
const PUBLIC_API = path.join(ROOT, "public", "api");
const UPSTREAM_ASSETS = path.join(ROOT, "public", "upstream");
const AVATARS = path.join(ROOT, "public", "avatars");
const REPO = "zcash/zips";
/* GITHUB_TOKEN can be in .env.local: without a token the GitHub API gives
 * the files of a few pull requests only. */
loadEnv(ROOT);
const COMMIT_BASE = `https://github.com/${REPO}`;
for (const d of [CONTENT, RENDERED, PUBLIC_API, path.join(PUBLIC_API, "zips"), UPSTREAM_ASSETS, AVATARS]) {
    fs.mkdirSync(d, { recursive: true });
}
const git = (args: string[]): string => spawnSync("git", ["-C", VENDOR, ...args], { encoding: "utf8" }).stdout.trim();
const readJsonSafe = <T,>(p: string): T | null => {
    try {
        return JSON.parse(fs.readFileSync(p, "utf8")) as T;
    }
    catch {
        return null;
    }
};
const writeIfChanged = (filePath: string, content: string): boolean => {
    if (fs.existsSync(filePath) && fs.readFileSync(filePath, "utf8") === content)
        return false;
    fs.writeFileSync(filePath, content);
    return true;
};
const copyIfChanged = (src: string, dest: string): boolean => {
    const next = fs.readFileSync(src);
    if (fs.existsSync(dest) && Buffer.compare(fs.readFileSync(dest), next) === 0)
        return false;
    fs.writeFileSync(dest, next);
    return true;
};
const hasVendor = fs.existsSync(ZIPS_DIR);
const forceFull = process.env.SYNC_FORCE_FULL === "1" || process.env.SYNC_FORCE_FULL === "true";
const prevMeta = readJsonSafe<{ commit?: string; syncedAt?: string }>(path.join(CONTENT, "meta.json"));
const commit = hasVendor ? git(["rev-parse", "HEAD"]) : (prevMeta?.commit ?? "");
if (!commit)
    throw new Error("sync: vendor/zips is missing and content/meta.json has no commit");
const commitShort = commit.slice(0, 10);
const nowIso = new Date().toISOString();
console.log(`sync: upstream ${REPO} @ ${commitShort}${hasVendor ? "" : " (reusing committed ZIP snapshots)"}`);
interface UpgradesFile {
    networks?: unknown[];
    upgrades?: Array<{ id: string; zips?: number[]; activations?: Record<string, { height?: number; date?: unknown }> }>;
}
interface ImplementationsFile {
    implementations?: Array<{ name: string; zips?: number[] }>;
}
interface CrossrefsFile {
    zips?: Record<string, unknown>;
}
interface SourcesFile {
    pulls?: unknown[];
}
interface WatchedPull {
    id: string;
    repo: string;
    number: number;
    label: string;
    note?: string;
    files?: string[];
}
const loadYaml = <T,>(p: string): T => (yaml.load(fs.readFileSync(path.join(ROOT, "data", p), "utf8")) as T | null) ?? ({} as T);
const upgradesYaml = loadYaml<UpgradesFile>("upgrades.yaml");
const implsYaml = loadYaml<ImplementationsFile>("implementations.yaml");
const crossrefsYaml = loadYaml<CrossrefsFile>("crossrefs.yaml");
/* Watched third-party PRs (data/sources.yaml), curated per-PR. Fail fast on
   a malformed entry: a bad id would produce broken /external/<id>/ routes,
   and a bad repo would fail later with a less obvious API error. */
const watchedPulls: WatchedPull[] = (loadYaml<SourcesFile>("sources.yaml").pulls ?? []).map((raw) => {
    const p = raw as Partial<WatchedPull> | null;
    if (!p || typeof p.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(p.id))
        throw new Error(`sync: sources.yaml entry needs an id matching [a-z0-9-]: ${JSON.stringify(raw)}`);
    if (typeof p.repo !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(p.repo))
        throw new Error(`sync: sources.yaml id ${p.id} needs repo "owner/name"`);
    if (!Number.isInteger(p.number) || typeof p.number !== "number" || p.number < 1)
        throw new Error(`sync: sources.yaml id ${p.id} needs a positive integer "number"`);
    if (typeof p.label !== "string" || p.label === "")
        throw new Error(`sync: sources.yaml ${p.repo}#${p.number} needs a label`);
    if (p.files !== undefined && (!Array.isArray(p.files) || p.files.length === 0 || p.files.some((f) => typeof f !== "string")))
        throw new Error(`sync: sources.yaml ${p.repo}#${p.number} needs "files" as a list of file paths`);
    return p as WatchedPull;
});
{
    const seen = new Set<string>();
    const groupRepo = new Map<string, string>();
    for (const p of watchedPulls) {
        const key = `${p.repo}#${p.number}`;
        if (seen.has(key))
            throw new Error(`sync: duplicate sources.yaml entry ${key}`);
        seen.add(key);
        const grouped = groupRepo.get(p.id);
        if (grouped && grouped !== p.repo)
            throw new Error(`sync: sources.yaml id ${p.id} groups different repos (${grouped}, ${p.repo})`);
        groupRepo.set(p.id, p.repo);
    }
}
if (watchedPulls.length > 0)
    console.log(`sync: watching ${watchedPulls.length} external PR(s): ${watchedPulls.map((p) => `${p.repo}#${p.number}`).join(", ")}`);
const crossrefFor = (slug: string): unknown => crossrefsYaml.zips?.[slug] ?? crossrefsYaml.zips?.[String(Number((slug.match(/(\d+)/) ?? [])[1] ?? ""))] ?? null;
const files = hasVendor
    ? fs
        .readdirSync(ZIPS_DIR)
        .filter((f) => /\.(md|rst)$/i.test(f))
        .filter((f) => !/^zip-(template|guide)/i.test(f))
        .sort()
    : [];
const IMAGES_DIR = path.join(VENDOR, "static", "assets", "images");
const IMAGE_RE = /\.(png|svg|jpe?g|gif|webp)$/i;
const assetNames = new Set<string>();
let assetsChanged = false;
if (hasVendor) {
    for (const f of fs.readdirSync(ZIPS_DIR)) {
        if (!/\.(md|rst)$/i.test(f)) {
            if (copyIfChanged(path.join(ZIPS_DIR, f), path.join(UPSTREAM_ASSETS, f)))
                assetsChanged = true;
            assetNames.add(f);
        }
    }
    if (fs.existsSync(IMAGES_DIR)) {
        const images = fs.readdirSync(IMAGES_DIR).filter((f) => IMAGE_RE.test(f) && !assetNames.has(f));
        const svgs = new Set([...assetNames, ...images].filter((f) => /\.svg$/i.test(f)));
        for (const f of images) {
            if (/\.png$/i.test(f) && svgs.has(f.replace(/\.png$/i, ".svg")))
                continue;
            if (copyIfChanged(path.join(IMAGES_DIR, f), path.join(UPSTREAM_ASSETS, f)))
                assetsChanged = true;
            assetNames.add(f);
        }
    }
}
else if (fs.existsSync(UPSTREAM_ASSETS)) {
    for (const f of fs.readdirSync(UPSTREAM_ASSETS))
        assetNames.add(f);
}
/** Fail fast when the RST renderer is unusable, before anything is written.
 *  Without this, a machine without docutils turns every RST ZIP into an error
 *  stub and overwrites the committed snapshots. */
function preflightRst(): void {
    let version: string;
    try {
        version = docutilsVersion();
    }
    catch (e) {
        throw new Error(`sync: the RST renderer is unavailable (python3 with docutils is required; run \`pip install docutils\`). ${errMessage(e)}`);
    }
    console.log(`sync: docutils ${version}`);
}
/** Render one document. Null if the reStructuredText conversion failed. */
async function render(source: string, format: "md" | "rst", links: LinkContext, slug: string): Promise<RenderedDocument | null> {
    try {
        return await renderDocument(source, { format, links, rst: docutilsRst, highlight: shikiAll });
    }
    catch (e) {
        if (!(e instanceof RenderError))
            throw e;
        console.warn(`sync: rst render failed for ${slug}: ${e.message}`);
        return null;
    }
}
/** Set SYNC_ALLOW_RENDER_FAILURES=1 to keep going when individual documents
 *  fail to render; they are then published as error stubs linking upstream. */
const ALLOW_RENDER_FAILURES = process.env.SYNC_ALLOW_RENDER_FAILURES === "1";

interface ZipDoc {
    slug: string;
    number: number | null;
    displayNumber: string;
    kind: "zip" | "draft";
    filename: string;
    format: "md" | "rst";
    title: string;
    abstract: string;
    status: string;
    revision: number | null;
    owners: string[];
    credits: string[];
    originalAuthors: string[];
    category: string;
    created: string | null;
    license: string;
    discussionsTo: string | null;
    pullRequests: string[];
    upstreamPath: string;
    upstreamUrl: string;
    headings: Heading[];
    wordCount: number;
    rendered: boolean;
}
interface PreviewFile {
    filename: string;
    status: string;
    additions: number;
    deletions: number;
    patch: string | null;
}
interface PreviewEntry {
    filename: string;
    slug: string;
    title: string;
    status: string;
    category?: string;
    headings: Heading[];
    format: "md" | "rst";
}
interface PrEntry {
    repo: string;
    source: string | null;
    number: number;
    title: string;
    author: string | null;
    createdAt: string;
    updatedAt: string;
    url: string;
    diffUrl: string;
    headRef: string;
    headRepo: string | null;
    headSha: string | null;
    additions: number;
    deletions: number;
    changedFiles: number;
    bodyExcerpt: string;
    zipRefs: number[];
    draftRefs: string[];
    mapped: boolean;
    claimed: boolean;
    files: PreviewFile[];
    filesTruncated: boolean;
    previews: PreviewEntry[];
    preview: PreviewEntry | null;
}
interface GithubPull {
    number: number;
    state?: string;
    title: string;
    body?: string | null;
    user?: { login?: string } | null;
    created_at: string;
    updated_at: string;
    html_url: string;
    diff_url: string;
    head?: { ref?: string; sha?: string; repo?: { full_name?: string } | null };
    additions?: number;
    deletions?: number;
    changed_files?: number;
}
interface GithubFile {
    filename: string;
    status: string;
    additions: number;
    deletions: number;
    patch?: string | null;
    /** Git blob id of the file at the head of the pull request. */
    sha?: string;
}
interface PreviewState {
    headSha: string | null;
    getPullHead: () => Promise<string>;
}
interface PreviewJob {
    idx: number;
    pr: PrEntry;
    fileKey: string;
    docFile: PreviewFile;
    state: PreviewState;
}
interface ExternalSource {
    id: string;
    repo: string;
    label: string;
    note: string | null;
    error: string | null;
}

async function main(): Promise<void> {
    const RENDER_CACHE_VERSION = 2;
    const renderCachePath = path.join(CONTENT, "render-cache.json");
    interface PrFilesCacheEntry {
        headSha: string;
        baseCommit: string;
        blobs: Record<string, string>;
    }
    interface RenderCache {
        version: number;
        docs: Record<string, { sha: string; rendered?: boolean; bodySha?: string }>;
        previews: Record<string, { title: string; status: string; category?: string; bodySha?: string }>;
        prFiles?: Record<string, PrFilesCacheEntry>;
    }
    const prevRenderCache = readJsonSafe<RenderCache>(renderCachePath);
    const prevDocsCache: RenderCache["docs"] = prevRenderCache?.version === RENDER_CACHE_VERSION ? prevRenderCache.docs ?? {} : {};
    const prevPreviewCache: RenderCache["previews"] = prevRenderCache?.version === RENDER_CACHE_VERSION ? prevRenderCache.previews ?? {} : {};
    const prevPrFilesCache: Record<string, PrFilesCacheEntry> = prevRenderCache?.version === RENDER_CACHE_VERSION ? prevRenderCache.prFiles ?? {} : {};
    const docsCache: RenderCache["docs"] = {};
    const previewCache: RenderCache["previews"] = {};
    const prFilesCache: Record<string, PrFilesCacheEntry> = {};
    let contentChanged = assetsChanged;
    const tree: Record<string, string> = {};
    if (hasVendor) {
        for (const line of git(["ls-tree", "-r", "HEAD", "--", "zips"]).split("\n")) {
            const entry = line.match(/^[^ ]+ blob ([0-9a-f]{40})\t(.+)$/);
            if (entry)
                tree[entry[2]] = entry[1];
        }
    }
    const shaFor = (filename: string): string => hasVendor
        ? (tree[`zips/${filename}`] ?? git(["hash-object", path.join(ZIPS_DIR, filename)]))
        : (prevDocsCache[filename]?.sha ?? "");
    if (hasVendor && files.some((f) => /\.rst$/i.test(f) && (prevDocsCache[f]?.sha !== shaFor(f) || !prevDocsCache[f]?.rendered)))
        preflightRst();
    const routes = new Map<string, string>();
    const zips: ZipDoc[] = [];
    const failures: string[] = [];
    const missingAssets: string[] = [];
    const renderedHtml = new Map<string, string>();
    const bodyShas = new Map<string, string>();
    let docsCacheHits = 0;
    if (hasVendor) {
        for (const filename of files) {
            const slug = filename.replace(/\.(md|rst)$/i, "");
            const zip = String(parseHeader(fs.readFileSync(path.join(ZIPS_DIR, filename), "utf8")).meta?.zip ?? "");
            routes.set(slug.toLowerCase(), /^\d+$/.test(zip) ? `/zip/${parseInt(zip, 10)}/` : `/drafts/${slug}/`);
        }
        const linkContext: LinkContext = { routes, assets: assetNames };
        for (const filename of files) {
            const slug = filename.replace(/\.(md|rst)$/i, "");
            const format: "md" | "rst" = /\.md$/i.test(filename) ? "md" : "rst";
            const raw = fs.readFileSync(path.join(ZIPS_DIR, filename), "utf8");
            const { meta: hdr, body } = parseHeader(raw);
            const bSha = bodyHash(body);
            if (bSha)
                bodyShas.set(filename, bSha);
            const { number, ...fields } = documentFields(hdr, slug);
            const sha = shaFor(filename);
            docsCache[filename] = bSha ? { sha, bodySha: bSha } : { sha };
            const htmlPath = path.join(RENDERED, `${slug}.html`);
            const cached = prevDocsCache[filename];
            let html: string;
            let renderedOk: boolean;
            if (cached && cached.sha === sha && cached.rendered && fs.existsSync(htmlPath)) {
                html = fs.readFileSync(htmlPath, "utf8");
                renderedOk = true;
                docsCacheHits++;
            }
            else {
                const doc = await render(raw, format, linkContext, slug);
                html = doc === null ? `<p class="render-error">This document could not be rendered (RST conversion failed). <a href="https://github.com/${REPO}/blob/${commit}/zips/${filename}">Read the source on GitHub.</a></p>` : doc.html;
                renderedOk = doc !== null;
                if (doc === null)
                    failures.push(filename);
                renderedHtml.set(slug, html);
            }
            docsCache[filename].rendered = renderedOk;
            for (const ref of upstreamRefs(html)) {
                if (!assetNames.has(ref))
                    missingAssets.push(`${filename}: ${ref}`);
            }
            const pullRequestRaw = hdr?.pull_request;
            const pullRequests = (Array.isArray(pullRequestRaw) ? pullRequestRaw : pullRequestRaw ? [pullRequestRaw] : [])
                .map((s) => {
                const m = String(s).match(/github\.com\/[\w.-]+\/[\w.-]+\/pull\/(\d+)/);
                return m ? `https://github.com/${REPO}/pull/${m[1]}` : null;
            })
                .filter((u): u is string => Boolean(u));
            zips.push({
                slug,
                number,
                displayNumber: number === null ? "???" : String(number),
                kind: number === null ? "draft" : "zip",
                filename,
                format,
                ...fields,
                pullRequests,
                upstreamPath: `zips/${filename}`,
                upstreamUrl: `${COMMIT_BASE}/blob/${commit}/zips/${filename}`,
                headings: extractHeadings(html),
                wordCount: wordCount(html),
                rendered: renderedOk,
            });
        }
        zips.sort((a, b) => {
            if (a.kind !== b.kind)
                return a.kind === "zip" ? -1 : 1;
            if (a.number !== null && b.number !== null)
                return a.number - b.number;
            return a.slug.localeCompare(b.slug);
        });
        console.log(`sync: parsed ${zips.length} documents (${zips.filter((z) => z.kind === "zip").length} ZIPs, ${zips.filter((z) => z.kind === "draft").length} drafts), ${failures.length} render failures, ${docsCacheHits} reused from render cache`);
        if (failures.length) {
            console.warn(`sync: failed: ${failures.join(", ")}`);
            if (!ALLOW_RENDER_FAILURES)
                throw new Error(`sync: ${failures.length} document(s) failed to render; nothing was written. Fix the renderer, or set SYNC_ALLOW_RENDER_FAILURES=1 to publish error stubs for them.`);
        }
        if (missingAssets.length)
            throw new Error(`sync: ${missingAssets.length} link(s) to a file that is not in public/upstream; nothing was written. ${missingAssets.slice(0, 10).join(", ")}`);
        for (const [slug, html] of renderedHtml) {
            if (writeIfChanged(path.join(RENDERED, `${slug}.html`), html))
                contentChanged = true;
        }
    }
    else {
        const prevZipsSnapshot = readJsonSafe<{ commit?: string; zips?: ZipDoc[] }>(path.join(CONTENT, "zips.json"));
        if (!Array.isArray(prevZipsSnapshot?.zips))
            throw new Error("sync: vendor/zips is missing and content/zips.json could not be read");
        for (const z of prevZipsSnapshot.zips) {
            zips.push(z);
            routes.set(z.slug.toLowerCase(), z.number !== null ? `/zip/${z.number}/` : `/drafts/${z.slug}/`);
            const cached = prevDocsCache[z.filename];
            if (cached) {
                docsCache[z.filename] = cached;
                if (cached.bodySha)
                    bodyShas.set(z.filename, cached.bodySha);
            }
        }
        console.log(`sync: reused ${zips.length} committed documents (${zips.filter((z) => z.kind === "zip").length} ZIPs, ${zips.filter((z) => z.kind === "draft").length} drafts)`);
    }
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
    const ghClient = createGitHubClient({ token });
    const gh = <T,>(url: string): Promise<T> => ghClient.json<T>(url);
    async function fillPatches(repo: string, number: number, files: GithubFile[] | null): Promise<void> {
        const missing = files?.filter((f) => !f.patch && f.additions + f.deletions > 0) ?? [];
        if (missing.length === 0)
            return;
        try {
            const diffText = await ghClient.text(`https://api.github.com/repos/${repo}/pulls/${number}`, "application/vnd.github.diff");
            const patches = splitDiff(diffText);
            for (const f of missing)
                f.patch = patches.get(f.filename) ?? null;
        }
        catch (e) {
            console.warn(`sync: full diff failed for ${repo}#${number} (${errMessage(e).slice(0, 100)})`);
        }
        const still = missing.filter((f) => !f.patch).map((f) => f.filename);
        if (still.length)
            console.warn(`sync: no patch for ${repo}#${number}: ${still.join(", ")}`);
    }
    const prClaimIndex = new Map<number, Array<number | string>>();
    for (const z of zips) {
        for (const url of z.pullRequests) {
            const n = Number(url.match(/pull\/(\d+)/)?.[1]);
            if (n) {
                const refs = prClaimIndex.get(n) ?? [];
                refs.push(z.number ?? z.slug);
                prClaimIndex.set(n, refs);
            }
        }
    }
    const ZIP_NUM_RE = /zip[\s_.-]?#?\s?(?:0*)(\d{1,4})\b/i;
    /* The ZIPs and drafts of a pull request are those whose file it changes,
     * and those whose Pull-Request header names it. A mention in the title,
     * body or branch name counts only when the file list is not available. */
    function mapPrToZips(pr: GithubPull, files: GithubFile[] | null): Array<number | string> {
        const hits = new Set<number | string>();
        for (const ref of prClaimIndex.get(pr.number) ?? [])
            hits.add(ref);
        if (files) {
            for (const f of files) {
                const m = f.filename.match(/^(?:zips\/)?(zip-0*(\d{1,4})|draft-([a-z0-9-]+))\.(?:md|rst)$/i);
                if (m)
                    hits.add(m[2] !== undefined ? Number(m[2]) : `draft-${m[3]}`);
            }
            return [...hits];
        }
        for (const h of [pr.title ?? "", pr.body ?? "", pr.head?.ref ?? ""]) {
            if (!h)
                continue;
            const zm = h.match(ZIP_NUM_RE);
            if (zm) {
                const n = Number(zm[1]);
                if (n > 0 && n < 10000 && zips.some((z) => z.number === n))
                    hits.add(n);
            }
            for (const d of zips.filter((z) => z.kind === "draft")) {
                if (h.toLowerCase().includes(d.slug.toLowerCase()))
                    hits.add(d.slug);
            }
        }
        return [...hits];
    }
    /* Fetch the primary repo's open PRs and shape them into snapshot entries,
     * mapped to ZIPs/drafts and matched against the Pull-Request header
     * claims. */
    /* The git blob of each file of each pull request, for scripts/watched.mts.
     * Not in the snapshot. */
    const blobs = new Map<string, string>();
    const noteBlobs = (repo: string, number: number, files: GithubFile[] | null): void => {
        for (const f of files ?? [])
            if (f.sha && f.status !== "removed")
                blobs.set(`${repo}#${number}:${f.filename}`, f.sha);
    };
    const prevPrsSnapshot = readJsonSafe<{ commit?: string; syncedAt?: string; error?: string | null; prs?: PrEntry[] }>(path.join(CONTENT, "prs.json"));
    const prevPrByNum = new Map<number, PrEntry>((Array.isArray(prevPrsSnapshot?.prs) ? prevPrsSnapshot.prs : []).map((p): [number, PrEntry] => [p.number, p]));
    const canReusePrFiles = !forceFull && prevPrsSnapshot?.commit === commit && !prevPrsSnapshot?.error;
    async function fetchPrs(repo: string): Promise<PrEntry[]> {
        let page = 1;
        const all: GithubPull[] = [];
        for (; page <= 4; page++) {
            const chunk = await gh<GithubPull[]>(`https://api.github.com/repos/${repo}/pulls?state=open&per_page=100&page=${page}`);
            all.push(...chunk);
            if (chunk.length < 100)
                break;
        }
        const canFetchFiles = Boolean(token);
        let filesFetched = 0;
        let filesReused = 0;
        const out = await mapPool(all, canFetchFiles ? GITHUB_CONCURRENCY : 1, async (pr): Promise<PrEntry> => {
            const prKey = `${repo}#${pr.number}`;
            const prev = canReusePrFiles ? prevPrByNum.get(pr.number) : undefined;
            const cachedFiles = canReusePrFiles ? prevPrFilesCache[prKey] : undefined;
            const headSha = pr.head?.sha ?? null;
            const reusable = Boolean(
                prev
                && !prev.filesTruncated
                && headSha
                && prev.headSha === headSha
                && cachedFiles
                && cachedFiles.headSha === headSha
                && cachedFiles.baseCommit === commit
            );
            let files: GithubFile[] | null = null;
            if (reusable && prev && cachedFiles) {
                files = prev.files.map((f) => ({ ...f, sha: cachedFiles.blobs[f.filename] }));
                prFilesCache[prKey] = cachedFiles;
                filesReused++;
            }
            else {
                const needsFiles = canFetchFiles || filesFetched < 12;
                if (needsFiles) {
                    filesFetched++;
                    try {
                        files = await gh<GithubFile[]>(`https://api.github.com/repos/${repo}/pulls/${pr.number}/files?per_page=100`);
                    }
                    catch {
                        files = null;
                    }
                }
                await fillPatches(repo, pr.number, files);
                if (files && headSha) {
                    const fileBlobs: Record<string, string> = {};
                    for (const f of files)
                        if (f.sha && f.status !== "removed")
                            fileBlobs[f.filename] = f.sha;
                    prFilesCache[prKey] = { headSha, baseCommit: commit, blobs: fileBlobs };
                }
            }
            const refs = mapPrToZips(pr, files);
            noteBlobs(repo, pr.number, files);
            const small = !files || (files.length <= 20 && files.every((f) => (f.patch ?? "").length < 400000));
            return {
                repo,
                source: null,
                number: pr.number,
                title: pr.title,
                author: pr.user?.login ?? null,
                createdAt: pr.created_at,
                updatedAt: pr.updated_at,
                url: pr.html_url,
                diffUrl: pr.diff_url,
                headRef: pr.head?.ref ?? "",
                headRepo: pr.head?.repo?.full_name ?? null,
                headSha,
                additions: pr.additions ?? 0,
                deletions: pr.deletions ?? 0,
                changedFiles: pr.changed_files ?? 0,
                bodyExcerpt: stripTags(String(pr.body ?? "")).slice(0, 300),
                zipRefs: refs.filter((r): r is number => typeof r === "number"),
                draftRefs: refs.filter((r): r is string => typeof r === "string"),
                mapped: refs.length > 0,
                claimed: prClaimIndex.has(pr.number),
                files: small && files ? files.map((f) => ({ filename: f.filename, status: f.status, additions: f.additions, deletions: f.deletions, patch: f.patch ?? null })) : [],
                filesTruncated: !small,
                previews: [],
                preview: null,
            };
        });
        out.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
        console.log(`sync: fetched ${out.length} open PRs (${filesReused} reused, ${filesFetched} fetched, ${ghClient.stats.requests} API calls, ${ghClient.stats.retries} retries)`);
        return out;
    }
    async function fetchWatchedPr(repo: string, number: number, source: WatchedPull, prev: PrEntry | undefined): Promise<PrEntry | null> {
        const pr = await gh<GithubPull>(`https://api.github.com/repos/${repo}/pulls/${number}`);
        if (!isOpenPull(pr)) {
            console.warn(`sync: ${repo}#${number} is ${pr.state ?? "closed"}: /external/ does not show it; remove its entry from data/sources.yaml`);
            return null;
        }
        const prKey = `${repo}#${number}`;
        const headSha = pr.head?.sha ?? null;
        const cachedFiles = !forceFull ? prevPrFilesCache[prKey] : undefined;
        const reusable = Boolean(
            prev
            && !prev.filesTruncated
            && headSha
            && prev.headSha === headSha
            && cachedFiles
            && cachedFiles.headSha === headSha
            && !source.files
        );
        let files: GithubFile[] | null = null;
        if (reusable && prev && cachedFiles) {
            files = prev.files.map((f) => ({ ...f, sha: cachedFiles.blobs[f.filename] }));
            prFilesCache[prKey] = cachedFiles;
        }
        else {
            try {
                files = await gh<GithubFile[]>(`https://api.github.com/repos/${repo}/pulls/${number}/files?per_page=100`);
            }
            catch {
                files = null;
            }
            const all = files;
            files = files && entryFiles(files, source.files);
            for (const name of all && source.files ? source.files : [])
                if (!files?.some((f) => f.filename === name))
                    console.warn(`sync: ${repo}#${number} does not change ${name}: correct "files" of its entry in data/sources.yaml`);
            await fillPatches(repo, number, files);
            if (files && headSha && !source.files) {
                const fileBlobs: Record<string, string> = {};
                for (const f of files)
                    if (f.sha && f.status !== "removed")
                        fileBlobs[f.filename] = f.sha;
                prFilesCache[prKey] = { headSha, baseCommit: commit, blobs: fileBlobs };
            }
        }
        const counts = files && source.files
            ? { additions: files.reduce((n, f) => n + f.additions, 0), deletions: files.reduce((n, f) => n + f.deletions, 0), changedFiles: files.length }
            : { additions: pr.additions ?? 0, deletions: pr.deletions ?? 0, changedFiles: pr.changed_files ?? 0 };
        noteBlobs(repo, number, files);
        const small = !files || (files.length <= 20 && files.every((f) => (f.patch ?? "").length < 400000));
        return {
            repo,
            source: source.id,
            number: pr.number,
            title: pr.title,
            author: pr.user?.login ?? null,
            createdAt: pr.created_at,
            updatedAt: pr.updated_at,
            url: pr.html_url,
            diffUrl: pr.diff_url,
            headRef: pr.head?.ref ?? "",
            headRepo: pr.head?.repo?.full_name ?? null,
            headSha,
            ...counts,
            bodyExcerpt: stripTags(String(pr.body ?? "")).slice(0, 300),
            zipRefs: [],
            draftRefs: [],
            mapped: false,
            claimed: false,
            files: small && files ? files.map((f) => ({ filename: f.filename, status: f.status, additions: f.additions, deletions: f.deletions, patch: f.patch ?? null })) : [],
            filesTruncated: !small,
            previews: [],
            preview: null,
        };
    }
    let prs: PrEntry[] = [];
    let prError: string | null = null;
    try {
        prs = await fetchPrs(REPO);
        const mappedCount = prs.filter((p) => p.mapped).length;
        console.log(`sync: mapped ${mappedCount}/${prs.length} PRs to ZIPs`);
    }
    catch (e) {
        prError = errMessage(e);
        console.warn(`sync: PR fetch failed (${prError})`);
        const prevPath = path.join(CONTENT, "prs.json");
        try {
            const prev = JSON.parse(fs.readFileSync(prevPath, "utf8")) as { syncedAt: string; error?: string | null; prs?: PrEntry[] };
            const ageH = (Date.now() - new Date(prev.syncedAt).getTime()) / 36e5;
            if (!prev.error && Array.isArray(prev.prs) && ageH < 24) {
                prs = prev.prs;
                prError = null;
                console.warn(`sync: reusing cached PR snapshot from ${prev.syncedAt} (${prs.length} PRs)`);
            }
        }
        catch {
        }
    }
    /* Watched external PRs, one fetch per configured entry. A failure reuses
     * that PR's previous snapshot for 24h, mirroring the primary-repo cache
     * behavior; group-level errors surface on the source's pages. */
    interface ExternalSnapshot {
        syncedAt?: string;
        prs?: PrEntry[];
    }
    const externalPrev = readJsonSafe<ExternalSnapshot>(path.join(CONTENT, "external.json"));
    const externalPrevPrs = externalPrev?.prs;
    const prevByKey = new Map<string, PrEntry>((Array.isArray(externalPrevPrs) ? externalPrevPrs : []).map((p): [string, PrEntry] => [`${p.repo}#${p.number}`, p]));
    const externalSources: ExternalSource[] = [];
    const externalPrs: PrEntry[] = [];
    {
        const groups = new Map<string, ExternalSource>();
        const ageH = externalPrev?.syncedAt ? (Date.now() - new Date(externalPrev.syncedAt).getTime()) / 36e5 : Infinity;
        for (const entry of watchedPulls) {
            const key = `${entry.repo}#${entry.number}`;
            let pr: PrEntry | null = null;
            let error: string | null = null;
            try {
                pr = await fetchWatchedPr(entry.repo, entry.number, entry, prevByKey.get(key));
                if (pr)
                    console.log(`sync: fetched ${key}`);
                else {
                    const prefix = `pr-${entry.id}-${entry.number}-`;
                    for (const f of fs.readdirSync(RENDERED)) {
                        if (f.startsWith(prefix) && f.endsWith(".html")) {
                            fs.rmSync(path.join(RENDERED, f), { force: true });
                            contentChanged = true;
                        }
                    }
                }
            }
            catch (e) {
                error = errMessage(e);
                console.warn(`sync: ${key} fetch failed (${error})`);
                const prev = prevByKey.get(key);
                if (prev && ageH < 24) {
                    pr = prev;
                    console.warn(`sync: reusing cached snapshot for ${key}`);
                }
                else {
                    console.warn(`sync: no usable cached snapshot for ${key} — skipping`);
                }
            }
            if (pr)
                externalPrs.push(pr);
            if (!groups.has(entry.id))
                groups.set(entry.id, { id: entry.id, repo: entry.repo, label: entry.label, note: entry.note ?? null, error });
            else if (error) {
                const group = groups.get(entry.id);
                if (group)
                    group.error = error;
            }
        }
        externalSources.push(...groups.values());
    }
    const upstreamDocs: UpstreamDoc[] = zips.map((z) => ({ where: REPO, slug: z.slug, sha: shaFor(z.filename), bodySha: bodyShas.get(z.filename), title: z.title }));
    const noteUpstream = (pr: PrEntry, files: Array<{ filename: string; status: string }>): void => {
        for (const f of files) {
            if (!DOC_RE.test(f.filename) || f.status === "removed")
                continue;
            const where = `${REPO}#${pr.number}`;
            const slug = docSlug(f.filename);
            if (!upstreamDocs.some((u) => u.where === where && u.slug === slug))
                upstreamDocs.push({ where, slug, sha: blobs.get(`${pr.repo}#${pr.number}:${f.filename}`), headRepo: pr.headRepo });
        }
    };
    for (const pr of prs)
        noteUpstream(pr, pr.files);
    const supersededPrs = new Set<PrEntry>();
    let previews = 0;
    let previewPrs = 0;
    const previewJobs: PreviewJob[] = [];
    for (const pr of [...prs, ...externalPrs]) {
        if (!pr.source && !pr.mapped && !pr.claimed)
            continue;
        const fileKey = pr.source ? `${pr.source}-${pr.number}` : String(pr.number);
        try {
            let docFiles: PreviewFile[] = pr.files.filter((f) => DOC_RE.test(f.filename) && f.status !== "removed");
            let headSha: string | null = pr.headSha;
            if ((docFiles.length === 0 || !headSha) && (pr.files.length === 0 || !headSha)) {
                const patchRes = await fetch(`https://github.com/${pr.repo}/pull/${pr.number}.patch`, {
                    headers: { "User-Agent": "zips.dev-sync" },
                    redirect: "follow",
                });
                if (!patchRes.ok)
                    throw new Error(`patch ${patchRes.status}`);
                const patchText = await patchRes.text();
                if (patchText.length < 4000000) {
                    const shas = [...patchText.matchAll(/^From ([0-9a-f]{40})/gm)].map((m) => m[1]);
                    if (shas.length)
                        headSha = headSha ?? shas[shas.length - 1];
                    const names = [...patchText.matchAll(/^diff --git a\/(\S+) b\/(\S+)$/gm)].map((m) => m[2]);
                    const patchDocs = names.filter((f) => DOC_RE.test(f));
                    if (patchDocs.length > 0 && docFiles.length === 0) {
                        const sections = patchText.split(/^(?=diff --git )/m);
                        const perFilePatch = (filename: string): string => sections.find((s) => s.match(/^diff --git a\/\S+ b\/(\S+)$/m)?.[1] === filename) ?? patchText.slice(0, 400000);
                        docFiles = patchDocs.map((filename) => ({ filename, status: "modified", additions: 0, deletions: 0, patch: null }));
                        if (pr.files.length === 0)
                            pr.files = docFiles.map((f) => ({ ...f, patch: perFilePatch(f.filename).slice(0, 400000) }));
                    }
                }
            }
            if (!pr.source)
                noteUpstream(pr, docFiles);
            if (docFiles.length === 0)
                continue;
            let pullHeadSha: string | null = null;
            const state: PreviewState = {
                headSha,
                getPullHead: async () => {
                    if (pullHeadSha)
                        return pullHeadSha;
                    const fr = spawnSync("git", ["-C", VENDOR, "fetch", "--depth", "1", "origin", `pull/${pr.number}/head`], {
                        encoding: "utf8",
                    });
                    if (fr.status !== 0)
                        throw new Error(`git fetch failed: ${fr.stderr.slice(0, 80)}`);
                    pullHeadSha = spawnSync("git", ["-C", VENDOR, "rev-parse", "FETCH_HEAD"], { encoding: "utf8" }).stdout.trim();
                    return pullHeadSha;
                },
            };
            for (const docFile of docFiles)
                previewJobs.push({ idx: previewJobs.length, pr, fileKey, docFile, state });
        }
        catch (e) {
            console.warn(`sync: preview failed for PR ${pr.number}: ${errMessage(e).slice(0, 100)}`);
        }
    }
    let previewCacheHits = 0;
    const previewTitles = new Map<string, string>();
    const previewBodyShas = new Map<string, string>();
    /* A preview links to the PR's version of each document the PR changes,
     * and shows the PR's version of each image it adds or changes. */
    const previewLinks = (pr: PrEntry, headSha: string | null): LinkContext => {
        const base = pr.source ? `/external/${pr.source}/${pr.number}` : `/prs/${pr.number}`;
        const prRoutes = new Map(routes);
        const prAssets = new Map<string, string>();
        for (const f of pr.files) {
            if (f.status === "removed")
                continue;
            if (DOC_RE.test(f.filename))
                prRoutes.set(docSlug(f.filename).toLowerCase(), `${base}/${docSlug(f.filename)}/`);
            else if (IMAGE_RE.test(f.filename) && headSha)
                prAssets.set(f.filename.replace(/^.*\//, ""), `https://raw.githubusercontent.com/${pr.headRepo ?? pr.repo}/${headSha}/${encodeURI(f.filename)}`);
        }
        return { routes: prRoutes, assets: assetNames, prAssets };
    };
    const renderPreviewJob = async (job: PreviewJob): Promise<PreviewEntry> => {
        const { pr, fileKey, docFile, state } = job;
        const slug = docSlug(docFile.filename);
        const format: "md" | "rst" = /\.md$/i.test(docFile.filename) ? "md" : "rst";
        const cacheKey = `${pr.repo}:${state.headSha ?? "nocommit"}:${docFile.filename}`;
        const metaKey = `${pr.repo}#${pr.number}:${docFile.filename}`;
        const htmlPath = path.join(RENDERED, `pr-${fileKey}-${slug}.html`);
        const cached = prevPreviewCache[cacheKey];
        if (cached && cached.bodySha !== undefined && fs.existsSync(htmlPath)) {
            const html = fs.readFileSync(htmlPath, "utf8");
            previewCache[cacheKey] = cached;
            previewTitles.set(metaKey, cached.title);
            if (cached.bodySha)
                previewBodyShas.set(metaKey, cached.bodySha);
            previewCacheHits++;
            return {
                filename: docFile.filename,
                slug,
                title: cached.title,
                status: cached.status,
                ...(cached.category ? { category: cached.category } : {}),
                headings: extractHeadings(html),
                format,
            };
        }
        let raw: string | null = null;
        if (pr.headRepo && state.headSha) {
            const rawRes = await fetch(`https://raw.githubusercontent.com/${pr.headRepo}/${state.headSha}/${docFile.filename}`, { headers: { "User-Agent": "zips.dev-sync" } });
            if (rawRes.ok)
                raw = await rawRes.text();
        }
        if (raw === null && state.headSha) {
            try {
                raw = await ghClient.text(`https://api.github.com/repos/${pr.repo}/contents/${encodeURI(docFile.filename)}?ref=${state.headSha}`, "application/vnd.github.raw+json");
            }
            catch {
                raw = null;
            }
        }
        if (raw === null) {
            if (pr.source || !hasVendor)
                throw new Error("head content unavailable");
            const sha = await state.getPullHead();
            const show = spawnSync("git", ["-C", VENDOR, "show", `${sha}:${docFile.filename}`], {
                encoding: "utf8",
                maxBuffer: 8 * 1024 * 1024,
            });
            if (show.status !== 0)
                throw new Error(`git show failed: ${show.stderr.slice(0, 80)}`);
            raw = show.stdout;
            state.headSha = sha;
        }
        if (!raw)
            throw new Error("file content unavailable");
        if (raw.length > 1500000)
            throw new Error("too large");
        const doc = await render(raw, format, previewLinks(pr, state.headSha), `pr-${fileKey}-${slug}`);
        if (doc === null)
            throw new Error("render failed");
        const { meta: hdr, html, headings } = doc;
        const bSha = bodyHash(parseHeader(raw).body) ?? "";
        const category = hdr?.category ? one(hdr.category).trim() : undefined;
        const entry: PreviewEntry = {
            filename: docFile.filename,
            slug,
            title: one(hdr?.title ?? pr.title).trim(),
            status: normalizeStatus(hdr?.status, "Draft").status,
            ...(category ? { category } : {}),
            headings,
            format,
        };
        if (writeIfChanged(htmlPath, html))
            contentChanged = true;
        previewCache[cacheKey] = { title: entry.title, status: entry.status, ...(category ? { category } : {}), bodySha: bSha };
        previewTitles.set(metaKey, entry.title);
        if (bSha)
            previewBodyShas.set(metaKey, bSha);
        return entry;
    };
    const results: Array<PreviewEntry | null> = new Array(previewJobs.length);
    let nextJob = 0;
    const CONCURRENCY = 8;
    const renderWorker = async (): Promise<void> => {
        while (nextJob < previewJobs.length) {
            const job = previewJobs[nextJob++];
            results[job.idx] = await renderPreviewJob(job).catch((e) => {
                console.warn(`sync: preview failed for PR ${job.pr.number} ${job.docFile.filename}: ${errMessage(e).slice(0, 100)}`);
                return null;
            });
        }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, previewJobs.length) }, renderWorker));
    const byPr = new Map<PrEntry, { rendered: PreviewEntry[]; state: PreviewState }>();
    for (const job of previewJobs) {
        const entry = results[job.idx];
        if (!entry)
            continue;
        const acc = byPr.get(job.pr) ?? { rendered: [], state: job.state };
        acc.rendered.push(entry);
        byPr.set(job.pr, acc);
    }
    for (const [pr, { rendered, state }] of byPr) {
        pr.previews = rendered;
        pr.preview = rendered[0] ?? null;
        pr.headSha = state.headSha;
    }
    for (const u of upstreamDocs) {
        if (u.where === REPO)
            continue;
        const pr = prs.find((p) => `${REPO}#${p.number}` === u.where);
        if (!pr)
            continue;
        const file = pr.files.find((f) => DOC_RE.test(f.filename) && docSlug(f.filename) === u.slug);
        if (!file)
            continue;
        const metaKey = `${pr.repo}#${pr.number}:${file.filename}`;
        u.title = previewTitles.get(metaKey) ?? u.title;
        u.bodySha = previewBodyShas.get(metaKey) ?? u.bodySha;
    }
    for (const pr of externalPrs) {
        const fileKey = `${pr.source}-${pr.number}`;
        const kept = pr.files.filter((file) => {
            const metaKey = `${pr.repo}#${pr.number}:${file.filename}`;
            const match = matchUpstream({
                ...file,
                sha: blobs.get(metaKey),
                bodySha: previewBodyShas.get(metaKey),
                title: previewTitles.get(metaKey),
            }, [pr.repo, pr.headRepo], upstreamDocs);
            if (!match)
                return true;
            if (!match.same) {
                console.warn(`sync: ${pr.repo}#${pr.number} ${file.filename}: ${match.by} has a document with this name, and no data says that it is the same one. /external/ shows it.`);
                return true;
            }
            console.warn(`sync: ${pr.repo}#${pr.number} ${file.filename} is in ${match.by} (${match.reason}): /external/ does not show it`);
            const removedPath = path.join(RENDERED, `pr-${fileKey}-${docSlug(file.filename)}.html`);
            if (fs.existsSync(removedPath)) {
                fs.rmSync(removedPath, { force: true });
                contentChanged = true;
            }
            delete previewCache[`${pr.repo}:${pr.headSha ?? "nocommit"}:${file.filename}`];
            return false;
        });
        if (kept.length < pr.files.length) {
            pr.files = kept;
            pr.previews = pr.previews.filter((p) => kept.some((k) => k.filename === p.filename));
            pr.preview = pr.previews[0] ?? null;
            if (noDocumentLeft(kept)) {
                console.warn(`sync: ${pr.repo}#${pr.number} has no document left: remove its entry from data/sources.yaml`);
                supersededPrs.add(pr);
            }
        }
    }
    if (supersededPrs.size > 0)
        externalPrs.splice(0, externalPrs.length, ...externalPrs.filter((p) => !supersededPrs.has(p)));
    externalSources.splice(0, externalSources.length, ...externalSources.filter((s) => s.error || externalPrs.some((p) => p.source === s.id)));
    for (const pr of [...prs, ...externalPrs]) {
        if (pr.previews.length === 0)
            continue;
        previews += pr.previews.length;
        previewPrs++;
    }
    console.log(`sync: rendered ${previews} previews for ${previewPrs} PRs (${previewCacheHits} reused, ${previewJobs.length - previewCacheHits} rendered, concurrency ${Math.min(CONCURRENCY, previewJobs.length)})`);
    // Retire the single-document pr-<number>.html outputs. Skipped when the PR
    // snapshot was reused from cache, so a stale snapshot keeps readable files.
    if (!prError) {
        let removedLegacy = 0;
        for (const f of fs.readdirSync(RENDERED)) {
            if (/^pr-\d+\.html$/.test(f)) {
                fs.unlinkSync(path.join(RENDERED, f));
                removedLegacy++;
            }
        }
        if (removedLegacy) {
            contentChanged = true;
            console.log(`sync: removed ${removedLegacy} legacy pr-<number>.html previews`);
        }
    }
    const authorsMap = readAuthorsMap(ROOT);
    const prAuthors = [...prs, ...externalPrs].map((p) => p.author).filter((a): a is string => Boolean(a));
    const avatarStats = await syncAvatars([...prAuthors, ...Object.values(authorsMap)], {
        dir: AVATARS,
        manifestPath: path.join(ROOT, "src", "lib", "avatars-manifest.json"),
        authors: authorsMap,
        force: forceFull,
    });
    if (avatarStats.changed)
        contentChanged = true;
    console.log(`sync: avatars ${avatarStats.fetched} fetched, ${avatarStats.reused} reused, ${avatarStats.removed} removed, ${avatarStats.failed} failed`);
    const publicZip = (z: ZipDoc): Omit<ZipDoc, "headings"> => {
        const { headings, ...rest } = z;
        return rest;
    };
    const sortedPrFiles = Object.fromEntries(Object.keys(prFilesCache).sort().map((k) => [k, prFilesCache[k]]));
    const nextRenderCache = JSON.stringify({ version: RENDER_CACHE_VERSION, docs: docsCache, previews: previewCache, prFiles: sortedPrFiles });
    if (writeIfChanged(renderCachePath, nextRenderCache))
        contentChanged = true;
    const buildSnapshots = (ts: string): Array<[string, string]> => {
        const meta = { repo: REPO, commit, commitShort, commitUrl: `${COMMIT_BASE}/commit/${commit}`, syncedAt: ts };
        const externalDoc = { syncedAt: ts, sources: externalSources, prs: externalPrs };
        const out: Array<[string, string]> = [
            [path.join(CONTENT, "zips.json"), JSON.stringify({ ...meta, zips }, null, 1)],
            [path.join(CONTENT, "meta.json"), JSON.stringify(meta, null, 2)],
            [path.join(CONTENT, "prs.json"), JSON.stringify({ ...meta, error: prError, prs })],
            [path.join(CONTENT, "external.json"), JSON.stringify(externalDoc)],
            [path.join(PUBLIC_API, "zips.json"), JSON.stringify({ ...meta, zips: zips.map(publicZip) })],
            [path.join(PUBLIC_API, "prs.json"), JSON.stringify({ ...meta, error: prError, prs })],
            [path.join(PUBLIC_API, "external.json"), JSON.stringify(externalDoc)],
            [path.join(PUBLIC_API, "meta.json"), JSON.stringify(meta)],
            [path.join(PUBLIC_API, "upgrades.json"), JSON.stringify({
                ...meta,
                networks: upgradesYaml.networks ?? [],
                upgrades: (upgradesYaml.upgrades ?? []).map((u) => ({ ...u, mainnet: u.activations?.mainnet?.date, testnet: u.activations?.testnet?.date })),
            })],
        ];
        for (const z of zips) {
            const zipNumber = z.number;
            if (zipNumber === null)
                continue;
            out.push([path.join(PUBLIC_API, "zips", `${zipNumber}.json`), JSON.stringify({
                ...publicZip(z),
                crossReferences: crossrefFor(z.slug),
                implementations: implsYaml.implementations
                    ?.filter((impl) => impl.zips?.includes(zipNumber))
                    .map((impl) => impl.name),
                upgrades: (upgradesYaml.upgrades ?? [])
                    .filter((u) => (u.zips ?? []).includes(zipNumber))
                    .map((u) => u.id),
            })]);
        }
        return out;
    };
    const prevSyncedAt = prevMeta?.syncedAt ?? null;
    const probe = buildSnapshots(prevSyncedAt ?? nowIso);
    const snapshotsDiffer = probe.some(([filePath, text]) => !fs.existsSync(filePath) || fs.readFileSync(filePath, "utf8") !== text);
    if (!contentChanged && !snapshotsDiffer && prevSyncedAt !== null) {
        console.log("sync: snapshots unchanged");
        return;
    }
    const finalSnapshots = prevSyncedAt && snapshotsDiffer ? buildSnapshots(nowIso) : probe;
    let written = 0;
    for (const [filePath, text] of finalSnapshots) {
        if (writeIfChanged(filePath, text))
            written++;
    }
    console.log(`sync: wrote ${written} snapshot file(s) under content/ + public/api/`);
}
main().catch((e) => {
    console.error(e);
    process.exit(1);
});
