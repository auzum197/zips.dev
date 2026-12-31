import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import { prBaseHref, prPreviews } from "./pr-links";
import type { ZipHeading, ZipTranslation } from "./types";
import type { Activation, Crossrefs, ExternalSnapshot, ExternalSource, Implementation, Network, NewProposal, PrMeta, PrPreview, Upgrade, UpgradeDoc, UpstreamMeta, ZipMeta, } from "./types";
export { prBaseHref, prPreviewHref, prPreviews } from "./pr-links";
const CONTENT = path.join(process.cwd(), "content");
const DATA = path.join(process.cwd(), "data");
function readJson<T>(file: string): T {
    return JSON.parse(fs.readFileSync(path.join(CONTENT, file), "utf8")) as T;
}
export function getMeta(): UpstreamMeta {
    return readJson<UpstreamMeta>("meta.json");
}
export function getZips(): ZipMeta[] {
    return readJson<{
        zips: ZipMeta[];
    }>("zips.json").zips;
}
export function getNumberedZips(): ZipMeta[] {
    return getZips().filter((z) => z.kind === "zip");
}
export function getDrafts(): ZipMeta[] {
    return getZips().filter((z) => z.kind === "draft");
}
export function getZipBySlug(slug: string): ZipMeta | undefined {
    return getZips().find((z) => z.slug === slug);
}
export function getZipByNumber(n: number): ZipMeta | undefined {
    return getNumberedZips().find((z) => z.number === n);
}
/** Where the relative links of a document go (LinkContext in
 *  src/lib/links.ts), as the sync computes it for the upstream documents:
 *  the page of each document, and the files in public/upstream. */
export function getLinkTargets(): { routes: [string, string][]; assets: string[] } {
    return {
        routes: getZips().map((z) => [z.slug.toLowerCase(), z.number !== null ? `/zip/${z.number}/` : `/drafts/${z.slug}/`]),
        assets: fs.readdirSync(path.join(process.cwd(), "public", "upstream")),
    };
}
export function getZipHtml(slug: string): string {
    return fs.readFileSync(path.join(CONTENT, "rendered", `${slug}.html`), "utf8");
}
/**
 * Spanish translation of a document, written by `pnpm translate` into
 * content/rendered-es/. Returns null when there is none, or when the English
 * source changed after it was made: a stale translation is not published.
 */
const translations = new Map<string, ZipTranslation | null>();
export function getZipTranslation(slug: string): ZipTranslation | null {
    if (!translations.has(slug))
        translations.set(slug, readZipTranslation(slug));
    return translations.get(slug) ?? null;
}
/** A document's title in a language: the translated one when there is a
 *  current translation, else the original. */
export function localTitle(zip: ZipMeta, locale: string): string {
    return locale === "es" ? (getZipTranslation(zip.slug)?.title ?? zip.title) : zip.title;
}
function readZipTranslation(slug: string): ZipTranslation | null {
    const zip = getZipBySlug(slug);
    return zip ? readTranslation(slug, zip.title, getZipHtml(slug)) : null;
}
/** The translation of a document in a pull request, with the same rule as
 *  getZipTranslation: null when there is none or when it is out of date. */
export function getPrPreviewTranslation(pr: PrMeta, preview: PrPreview): ZipTranslation | null {
    const html = getPrPreviewHtml(pr, preview.slug);
    const key = `pr-${pr.source ? `${pr.source}-${pr.number}` : pr.number}-${preview.slug}`;
    if (html === null)
        return null;
    if (!translations.has(key))
        translations.set(key, readTranslation(key, preview.title, html));
    return translations.get(key) ?? null;
}
/** A preview's title in a language. */
export function localPreviewTitle(pr: PrMeta, preview: PrPreview, locale: string): string {
    return locale === "es" ? (getPrPreviewTranslation(pr, preview)?.title ?? preview.title) : preview.title;
}
function readTranslation(key: string, title: string, sourceHtml: string): ZipTranslation | null {
    const dir = path.join(CONTENT, "rendered-es");
    const metaPath = path.join(dir, `${key}.json`);
    const htmlPath = path.join(dir, `${key}.html`);
    if (!fs.existsSync(metaPath) || !fs.existsSync(htmlPath))
        return null;
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as {
        sourceSha: string;
        model: string;
        title: string;
        headings: ZipHeading[];
    };
    const sourceSha = crypto.createHash("sha256").update(`${sourceHtml}\n${title}`).digest("hex");
    if (meta.sourceSha !== sourceSha)
        return null;
    return { title: meta.title, headings: meta.headings, model: meta.model, html: fs.readFileSync(htmlPath, "utf8") };
}
export function getPrs(): PrMeta[] {
    // Only the primary repo: external-source PRs live in external.json and
    // are exposed through the getExternal* helpers below.
    return readJson<{
        prs: PrMeta[];
        error: string | null;
    }>("prs.json").prs.filter((p) => (p.source ?? null) === null);
}
export function getPrByNumber(n: number): PrMeta | undefined {
    return getPrs().find((p) => p.number === n);
}
/** Base URL path for a PR overview page, namespaced per repository. No
 *  trailing slash — callers append "/<slug>/" style suffixes. */
export function getPrPreviewHtml(pr: PrMeta, slug: string): string | null {
    // External PR previews are file-keyed by source id so PR numbers from
    // different repos cannot collide.
    const key = pr.source ? `${pr.source}-${pr.number}` : String(pr.number);
    const p = path.join(CONTENT, "rendered", `pr-${key}-${slug}.html`);
    if (fs.existsSync(p))
        return fs.readFileSync(p, "utf8");
    const legacy = path.join(CONTENT, "rendered", `pr-${pr.number}.html`);
    return fs.existsSync(legacy) ? fs.readFileSync(legacy, "utf8") : null;
}
export function previewCategory(pr: PrMeta, pv: PrPreview): string | null {
    if (pv.category)
        return pv.category;
    const patch = pr.files.find((f) => f.filename === pv.filename)?.patch;
    if (!patch)
        return null;
    const match = /^\+?\s*Category:\s*(.+)$/m.exec(patch);
    return match ? match[1].trim() : null;
}
export function getPrError(): string | null {
    return readJson<{
        error: string | null;
    }>("prs.json").error;
}
/* Watched third-party PR groups: curated per-PR in data/sources.yaml, fetched
 * by sync into content/external.json, rendered under /external/<id>/<number>/. */
const externalDoc = () => readJson<ExternalSnapshot>("external.json");
export function getExternalSources(): ExternalSource[] {
    return externalDoc().sources;
}
export function getExternalSource(id: string): ExternalSource | undefined {
    return getExternalSources().find((s) => s.id === id);
}
export function getExternalPrs(): PrMeta[] {
    return externalDoc().prs;
}
export function getExternalPrsForSource(id: string): PrMeta[] {
    return getExternalPrs().filter((p) => p.source === id);
}
export function getExternalPr(id: string, n: number): PrMeta | undefined {
    return getExternalPrs().find((p) => p.source === id && p.number === n);
}
const day = (v: unknown): string | undefined => v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "string" ? v.slice(0, 10) : undefined;
type UpgradesDoc = {
    networks?: Network[];
    upgrades?: Array<Omit<Upgrade, "activations" | "mainnet" | "testnet"> & {
        activations?: Record<string, {
            height?: number;
            date?: unknown;
            expected?: unknown;
        }>;
    }>;
};
const upgradesDoc = () => yaml.load(fs.readFileSync(path.join(DATA, "upgrades.yaml"), "utf8")) as UpgradesDoc;
export function getNetworks(): Network[] {
    return upgradesDoc().networks ?? [];
}
export function getUpgrades(): Upgrade[] {
    return (upgradesDoc().upgrades ?? []).map((u) => {
        const activations: Record<string, Activation> = {};
        for (const [net, a] of Object.entries(u.activations ?? {}))
            activations[net] = { height: a.height, date: day(a.date), expected: day(a.expected) };
        return { ...u, activations, mainnet: activations.mainnet?.date, testnet: activations.testnet?.date };
    });
}
export function getUpgradeDocs(u: Upgrade): UpgradeDoc[] {
    const fromPr = (slug: string, number: number | null): UpgradeDoc | null => {
        for (const pr of [...getPrs(), ...getExternalPrs()]) {
            const preview = prPreviews(pr).find((p) => p.slug === slug);
            if (!preview)
                continue;
            const base = prBaseHref(pr);
            return {
                key: slug,
                number,
                title: preview.title,
                status: preview.status,
                category: "",
                href: `${base}/${slug}/`,
                pr: { number: pr.number, href: `${base}/`, source: pr.source },
            };
        }
        return null;
    };
    const merged = (z: ZipMeta): UpgradeDoc => ({
        key: z.slug,
        number: z.number,
        title: z.title,
        status: z.status,
        category: z.category,
        zip: z,
        href: z.number !== null ? `/zip/${z.number}/` : `/drafts/${z.slug}/`,
    });
    const missing = (key: string, number: number | null): UpgradeDoc => ({ key, number, title: "", status: "", category: "", href: null });
    const docs: UpgradeDoc[] = [];
    for (const n of u.zips) {
        const slug = `zip-${String(n).padStart(4, "0")}`;
        const z = getZipByNumber(n);
        docs.push(z ? merged(z) : fromPr(slug, n) ?? missing(slug, n));
    }
    for (const slug of u.drafts ?? []) {
        const z = getDrafts().find((d) => d.slug === slug);
        docs.push(z ? merged(z) : fromPr(slug, null) ?? missing(slug, null));
    }
    return docs;
}
export function prsForUpgrade(u: Upgrade): PrMeta[] {
    const slugs = new Set([...u.zips.map((n) => `zip-${String(n).padStart(4, "0")}`), ...(u.drafts ?? [])]);
    return [...getPrs(), ...getExternalPrs()]
        .filter((pr) => prPreviews(pr).some((p) => slugs.has(p.slug)))
        .sort((x, y) => y.updatedAt.localeCompare(x.updatedAt));
}
export function getImplementations(): Implementation[] {
    const doc = yaml.load(fs.readFileSync(path.join(DATA, "implementations.yaml"), "utf8")) as {
        implementations: Implementation[];
    };
    return doc.implementations ?? [];
}
const crossrefsDoc = () => yaml.load(fs.readFileSync(path.join(DATA, "crossrefs.yaml"), "utf8")) as {
    zips: Record<string, Crossrefs>;
};
export function getCrossrefs(slug: string): Crossrefs | null {
    return crossrefsDoc().zips[slug] ?? null;
}
export function getAllCrossrefs(): Record<string, Crossrefs> {
    return crossrefsDoc().zips;
}
export function prsForZip(number: number): PrMeta[] {
    return getPrs().filter((p) => p.zipRefs.includes(number));
}
export function prsForDraft(slug: string): PrMeta[] {
    return getPrs().filter((p) => p.draftRefs.includes(slug));
}
const ADDED_DOC_RE = /^(?:zips\/)?(zip-0*(\d{1,4})|draft-([a-z0-9-]+))\.(?:md|rst)$/i;
export function getNewProposals(): NewProposal[] {
    const out: NewProposal[] = [];
    const seen = new Set<string>();
    // Canonical PRs and watched third-party PRs both introduce documents;
    // the UI badges the third-party ones.
    for (const pr of [...getPrs(), ...getExternalPrs()]) {
        for (const f of pr.files) {
            if (f.status !== "added")
                continue;
            const m = f.filename.match(ADDED_DOC_RE);
            if (!m)
                continue;
            const isZip = m[2] !== undefined;
            const slug = isZip
                ? `zip-${String(Number(m[2])).padStart(4, "0")}`
                : `draft-${m[3]}`;
            if (seen.has(slug))
                continue;
            seen.add(slug);
            out.push({
                pr,
                slug,
                number: isZip ? Number(m[2]) : null,
                kind: isZip ? "zip" : "draft",
            });
        }
    }
    return out.sort((a, b) => b.pr.updatedAt.localeCompare(a.pr.updatedAt));
}
export function upgradeNameForZip(number: number): Upgrade[] {
    return getUpgrades().filter((u) => u.zips.includes(number));
}
export function allZipNumbers(): number[] {
    return getNumberedZips()
        .map((z) => z.number)
        .filter((n): n is number => n !== null);
}
