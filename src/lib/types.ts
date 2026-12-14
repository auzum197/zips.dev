export interface ZipHeading {
    level: number;
    id: string;
    text: string;
}
export interface ZipMeta {
    slug: string;
    number: number | null;
    displayNumber: string;
    kind: "zip" | "draft";
    filename: string;
    format: "md" | "rst";
    title: string;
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
    headings: ZipHeading[];
    wordCount: number;
    rendered: boolean;
}
/** A machine translation of a document's rendered HTML. */
export interface ZipTranslation {
    title: string;
    headings: ZipHeading[];
    html: string;
    /** Model that made the translation, e.g. "glm-5.3". */
    model: string;
}
export type { Locale } from "@/i18n/config";
export interface UpstreamMeta {
    repo: string;
    commit: string;
    commitShort: string;
    commitUrl: string;
    syncedAt: string;
}
export interface PrFile {
    filename: string;
    status: string;
    additions: number;
    deletions: number;
    patch: string | null;
}
export interface PrPreview {
    filename: string;
    /** Basename of `filename` without extension, e.g. "zip-0316" or "draft-arya-wallet-to-wallet-messaging". */
    slug: string;
    title: string;
    status: string;
    headings: ZipHeading[];
    format: "md" | "rst";
}
export interface NewProposal {
    pr: PrMeta;
    slug: string;
    number: number | null;
    kind: "zip" | "draft";
}
export interface PrMeta {
    /** GitHub repo the PR targets: "zcash/zips" for primary, else the watched source. */
    repo: string;
    /** sources.yaml id when this PR is watched externally, else null. */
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
    files: PrFile[];
    filesTruncated: boolean;
    /** Every changed ZIP/draft document rendered from the PR head, in file-list order. */
    previews: PrPreview[];
    /** First element of `previews`; kept for backward compatibility of the public API. */
    preview: PrPreview | null;
}
/** A watched third-party PR group from data/sources.yaml (snapshot copy carries sync-time error). */
export interface ExternalSource {
    id: string;
    repo: string;
    label: string;
    note?: string | null;
    error?: string | null;
}
export interface ExternalSnapshot {
    syncedAt: string;
    sources: ExternalSource[];
    prs: PrMeta[];
}
/** A network that an upgrade activates on: data/upgrades.yaml `networks`. */
export interface Network {
    id: string;
    name: string;
    /** Base URL of a ZecBlock v1 API for this network. */
    api?: string;
    /** Block target spacing in seconds. */
    spacing?: number;
}
export interface Activation {
    height?: number;
    /** YYYY-MM-DD (UTC) of the activation block. Not set before it is mined. */
    date?: string;
    /** YYYY-MM-DD (UTC) that the activation is expected on, before it is mined. */
    expected?: string;
}
export interface Upgrade {
    id: string;
    name: string;
    code: string;
    /** Activation dates of the two first networks: the public API has had these fields from the start. */
    mainnet?: string;
    testnet?: string;
    /** One entry per network id. */
    activations: Record<string, Activation>;
    status?: string;
    summary: string;
    zips: number[];
    /** Slugs of included documents that have no ZIP number. */
    drafts?: string[];
}
/** An included document of an upgrade, at the place where the site has it. */
export interface UpgradeDoc {
    key: string;
    number: number | null;
    title: string;
    status: string;
    category: string;
    /** The catalogue entry, when the document is merged. */
    zip?: ZipMeta;
    /** Site path, or null when no snapshot has the document. */
    href: string | null;
    /** The open PR that has the document, when it is not merged. */
    pr?: {
        number: number;
        href: string;
        source: string | null;
    };
}
export interface Implementation {
    name: string;
    label: string;
    url: string;
    level: "consensus" | "sdk" | "wallet" | "infrastructure" | string;
    notes: string;
    zips: number[];
}
export interface Crossrefs {
    related?: string[];
    analogous_bips?: string[];
    spec_sections?: string[];
}
export type ZipStatusGroup = "final" | "proposed" | "draft" | "reserved" | "obsolete" | "withdrawn" | "active" | "other";
export function statusGroup(status: string): ZipStatusGroup {
    const s = status.toLowerCase();
    if (s.includes("final"))
        return "final";
    if (s.includes("proposed"))
        return "proposed";
    if (s.includes("draft"))
        return "draft";
    if (s.includes("reserved"))
        return "reserved";
    if (s.includes("obsolete"))
        return "obsolete";
    if (s.includes("withdrawn"))
        return "withdrawn";
    if (s.includes("active"))
        return "active";
    return "other";
}
