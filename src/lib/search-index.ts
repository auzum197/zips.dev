import manifest from "./avatars-manifest.json";

export type EntryIcon = "file" | "pr" | "diff";

export type Author = {
    id: string;
    name: string;
    github: string | null;
    avatar: string | null;
    total: number;
    haystack: string;
};

export type Entry = {
    group: "zips" | "drafts" | "prs" | "external";
    href: string;
    number: string | null;
    icon: EntryIcon;
    lead?: string;
    title: string;
    hint?: string;
    authorIds: string[];
    titleHaystack: string;
    haystack: string;
    docs?: Entry[];
    nested?: boolean;
};

export type SearchIndex = {
    entries: Entry[];
    authors: Author[];
    authorsById: Map<string, Author>;
};

export type Caps = Record<Entry["group"], number>;
export const PALETTE_CAPS: Caps = { zips: 5, drafts: 3, prs: 3, external: 3 };
export const SCOPED_PALETTE_CAPS: Caps = { zips: 12, drafts: 6, prs: 8, external: 4 };
export const PAGE_CAPS: Caps = { zips: 30, drafts: 15, prs: 15, external: 15 };
const MAX_DOCS = 3;

type ApiZip = {
    slug: string;
    number: number | null;
    kind: string;
    title: string;
    status: string;
    owners?: string[];
    originalAuthors?: string[];
    credits?: string[];
};
type ApiPr = {
    source: string | null;
    number: number;
    title: string;
    author: string | null;
    previews?: { slug: string; filename: string; title: string }[];
};

const AVATARS: Record<string, string> = manifest.avatars;
const NAME_TO_GITHUB: Record<string, string> = manifest.authors;

const stripEmail = (raw: string): string => raw.replace(/\s*<[^>]+>\s*$/, "").trim();
export const cleanAuthorDisplayName = (raw: string): string =>
    stripEmail(raw)
        .replace(/\s*\([^)]*\)\s*$/, "")
        .replace(/^@+/, "")
        .trim();

const unaccent = (text: string): string =>
    text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const getJson = <T,>(url: string): Promise<T | null> =>
    fetch(url).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).catch(() => null);

let cachedIndex: Promise<SearchIndex> | null = null;

export function loadSearchIndex(): Promise<SearchIndex> {
    cachedIndex ??= Promise.all([
        getJson<{ zips: ApiZip[] }>("/api/zips.json"),
        getJson<{ prs: ApiPr[] }>("/api/prs.json"),
        getJson<{ sources: { id: string; label: string }[]; prs: ApiPr[] }>("/api/external.json"),
    ]).then(([zips, prs, external]) => {
        if (!zips)
            cachedIndex = null;

        const authorsById = new Map<string, Author>();
        const canonicalNameByGithub = new Map<string, string>();
        for (const [displayName, gh] of Object.entries(NAME_TO_GITHUB)) {
            const key = gh.toLowerCase();
            const cleaned = cleanAuthorDisplayName(displayName);
            const prev = canonicalNameByGithub.get(key);
            if (!prev || (cleaned.length > 0 && prev.toLowerCase() === key && cleaned.toLowerCase() !== key)) {
                canonicalNameByGithub.set(key, cleaned);
            }
        }

        function ensureAuthor(rawName: string, explicitGithub?: string | null): Author {
            const withoutEmail = stripEmail(rawName);
            const display = cleanAuthorDisplayName(withoutEmail);
            const mappedGithub = explicitGithub ?? NAME_TO_GITHUB[withoutEmail] ?? NAME_TO_GITHUB[display] ?? null;
            const ghLower = mappedGithub?.toLowerCase() ?? null;
            const key = ghLower ? `gh:${ghLower}` : `name:${unaccent(display)}`;
            const existing = authorsById.get(key);
            if (existing) {
                if (ghLower && existing.name.toLowerCase() === ghLower && display.toLowerCase() !== ghLower) {
                    existing.name = display;
                }
                const extra = unaccent(`${withoutEmail} ${display}`);
                if (!existing.haystack.includes(extra)) {
                    existing.haystack = `${existing.haystack} ${extra}`;
                }
                return existing;
            }
            const resolvedName = ghLower && display.toLowerCase() === ghLower
                ? canonicalNameByGithub.get(ghLower) ?? display
                : display;
            const author: Author = {
                id: key,
                name: resolvedName,
                github: mappedGithub,
                avatar: ghLower ? (AVATARS[ghLower] ?? null) : null,
                total: 0,
                haystack: unaccent(`${resolvedName} ${withoutEmail} ${mappedGithub ?? ""} ${mappedGithub ? `@${mappedGithub}` : ""}`),
            };
            authorsById.set(key, author);
            return author;
        }

        const pr = (p: ApiPr, group: "prs" | "external", href: string, hint?: string): Entry => {
            const authorIds: string[] = [];
            const authorTokens: string[] = [];
            if (p.author) {
                const author = ensureAuthor(p.author, p.author);
                authorIds.push(author.id);
                authorTokens.push(author.name, p.author, `@${p.author}`);
                author.total += 1;
            }
            const titleHaystack = unaccent(`#${p.number} pr ${p.number} ${p.title} ${hint ?? ""}`);
            return {
                group,
                href,
                number: String(p.number),
                icon: "pr",
                title: p.title,
                hint: [hint, `#${p.number}`].filter(Boolean).join(" "),
                authorIds,
                titleHaystack,
                haystack: unaccent(`${titleHaystack} ${authorTokens.join(" ")}`),
                docs: (p.previews ?? []).map((d): Entry => ({
                    group,
                    href: `${href}${d.slug}/`,
                    number: null,
                    icon: "diff",
                    title: d.title || d.slug,
                    authorIds,
                    titleHaystack: unaccent(`${d.title} ${d.slug} ${d.filename}`),
                    haystack: unaccent(`${d.title} ${d.slug} ${d.filename} ${authorTokens.join(" ")}`),
                    nested: true,
                })),
            };
        };

        const zipEntries = (zips?.zips ?? []).map((z): Entry => {
            const number = z.kind === "zip" && z.number !== null ? String(z.number) : null;
            const seen = new Set<string>();
            const authorIds: string[] = [];
            const authorTokens: string[] = [];
            for (const field of [z.owners, z.originalAuthors, z.credits]) {
                for (const raw of field ?? []) {
                    const display = cleanAuthorDisplayName(raw);
                    if (!display) continue;
                    const author = ensureAuthor(raw);
                    if (seen.has(author.id)) continue;
                    seen.add(author.id);
                    authorIds.push(author.id);
                    authorTokens.push(author.name);
                    if (author.github) authorTokens.push(author.github, `@${author.github}`);
                    author.total += 1;
                }
            }
            if (number !== null) {
                const titleHaystack = unaccent(`zip ${number} zip-${number} ${z.title}`);
                return {
                    group: "zips",
                    href: `/zip/${number}/`,
                    number,
                    icon: "file",
                    lead: number,
                    title: z.title,
                    hint: z.status.replace(/\[[^\]]*\]\s*/g, "").split(",")[0].trim(),
                    authorIds,
                    titleHaystack,
                    haystack: unaccent(`${titleHaystack} ${authorTokens.join(" ")}`),
                };
            }
            const titleHaystack = unaccent(`draft ${z.title} ${z.slug}`);
            return {
                group: "drafts",
                href: `/drafts/${z.slug}/`,
                number: null,
                icon: "file",
                title: z.title,
                authorIds,
                titleHaystack,
                haystack: unaccent(`${titleHaystack} ${authorTokens.join(" ")}`),
            };
        });

        const entries: Entry[] = [
            ...zipEntries,
            ...(prs?.prs ?? []).map((p) => pr(p, "prs", `/prs/${p.number}/`, p.author ?? undefined)),
            ...(external?.prs ?? []).map((p) => pr(p, "external", `/external/${p.source}/${p.number}/`, external?.sources.find((s) => s.id === p.source)?.label)),
        ];

        const authors = [...authorsById.values()].sort(
            (a, b) =>
                Number(b.avatar !== null) - Number(a.avatar !== null) ||
                b.total - a.total ||
                a.name.localeCompare(b.name)
        );

        return { entries, authors, authorsById };
    });
    return cachedIndex;
}

export function loadIndex(): Promise<Entry[]> {
    return loadSearchIndex().then((data) => data.entries);
}

export const textIcon = (url: string): EntryIcon =>
    /\/(prs|external\/[^/]+)\/\d+\/[^/]+\/$/.test(url)
        ? "diff"
        : /\/(prs|external\/[^/]+)\/\d+\/$/.test(url)
            ? "pr"
            : "file";

export function isAuthorPrioritized(rawQuery: string, matchedAuthors: Author[]): boolean {
    const trimmed = rawQuery.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith("@")) return true;
    const cleaned = unaccent(trimmed);
    return matchedAuthors.some(
        (a) => unaccent(a.name) === cleaned || (a.github !== null && unaccent(a.github) === cleaned)
    );
}

export function matchAuthors(authors: Author[], rawQuery: string, limit = 3): Author[] {
    const trimmed = rawQuery.trim();
    if (!trimmed) return [];
    const cleaned = unaccent(trimmed).replace(/^(?:author:|by:|@)/, "").trim();
    if (!cleaned) return trimmed.startsWith("@") ? authors.slice(0, limit) : [];
    const words = cleaned.split(/\s+/).filter(Boolean);
    return authors
        .map((a) => {
            if (!words.every((w) => a.haystack.includes(w))) return null;
            const lowerName = unaccent(a.name);
            const lowerGh = unaccent(a.github ?? "");
            const rank = lowerGh === cleaned || lowerName === cleaned
                ? 0
                : lowerGh.startsWith(cleaned) || lowerName.startsWith(cleaned)
                    ? 1
                    : 2;
            return { a, rank };
        })
        .filter((x): x is { a: Author; rank: number } => x !== null)
        .sort((x, y) => x.rank - y.rank || y.a.total - x.a.total)
        .slice(0, limit)
        .map((x) => x.a);
}

export function matchEntries(
    entries: Entry[],
    rawQuery: string,
    caps: Caps,
    authorIds: string[] = []
): Entry[] {
    const scoped = authorIds.length
        ? entries.filter((e) => authorIds.every((id) => e.authorIds.includes(id)))
        : entries;
    const q = unaccent(rawQuery.trim());
    if (!q) {
        return authorIds.length
            ? (Object.keys(caps) as Entry["group"][]).flatMap((g) =>
                scoped.filter((e) => e.group === g).slice(0, caps[g])
            )
            : [];
    }
    const words = q.split(/\s+/).filter(Boolean);
    const num = q.replace(/^(zip|pr)?[\s#-]*/, "");
    const ok = (e: Entry) => words.every((w) => e.haystack.includes(w));
    const rank = (e: Entry) => e.number === num
        ? 0
        : e.number?.startsWith(num) && /^\d+$/.test(num)
            ? 1
            : unaccent(e.title).startsWith(q)
                ? 2
                : words.every((w) => e.titleHaystack.includes(w))
                    ? 3
                    : 4;
    const hits = scoped
        .map((e, i) => {
            const docs = e.number === num ? e.docs ?? [] : (e.docs ?? []).filter(ok);
            return ok(e) || docs.length
                ? { e, docs, r: Math.min(ok(e) ? rank(e) : 4, ...docs.map(rank)), i }
                : null;
        })
        .filter((x) => x !== null)
        .sort((a, b) => a.r - b.r || a.i - b.i);
    return (Object.keys(caps) as Entry["group"][]).flatMap((g) =>
        hits
            .filter((x) => x.e.group === g)
            .slice(0, caps[g])
            .flatMap((x) => [x.e, ...x.docs.slice(0, MAX_DOCS)])
    );
}

export function coAuthorsFor(
    entries: Entry[],
    authorsById: Map<string, Author>,
    selectedAuthorIds: string[]
): Author[] {
    if (!selectedAuthorIds.length) return [];
    const selected = new Set(selectedAuthorIds);
    const counts = new Map<string, number>();
    for (const e of entries) {
        if (e.nested) continue;
        if (!selectedAuthorIds.every((id) => e.authorIds.includes(id))) continue;
        for (const id of e.authorIds) {
            if (selected.has(id)) continue;
            counts.set(id, (counts.get(id) ?? 0) + 1);
        }
    }
    const result: Author[] = [];
    for (const [id, total] of counts) {
        const base = authorsById.get(id);
        if (base) result.push({ ...base, total });
    }
    return result.sort(
        (a, b) =>
            Number(b.avatar !== null) - Number(a.avatar !== null) ||
            b.total - a.total ||
            a.name.localeCompare(b.name)
    );
}

export function matchingAuthorIdsForEntry(
    entry: Entry,
    rawQuery: string,
    authorsById: Map<string, Author>,
    activeAuthorIds: string[]
): Set<string> {
    const matched = new Set<string>();
    for (const id of activeAuthorIds) {
        if (entry.authorIds.includes(id)) {
            matched.add(id);
        }
    }
    const cleaned = unaccent(rawQuery.trim()).replace(/^(?:author:|by:|@)/, "").trim();
    if (!cleaned) return matched;
    const words = cleaned.split(/\s+/).filter(Boolean);
    for (const id of entry.authorIds) {
        const a = authorsById.get(id);
        if (a && words.some((w) => w.length >= 2 && a.haystack.includes(w))) {
            matched.add(id);
        }
    }
    return matched;
}

export function authorParamValue(author: Author): string {
    return author.github ?? author.name;
}

export function findAuthorByParam(authors: Author[], param: string): Author | null {
    const cleaned = unaccent(param.trim().replace(/^@+/, ""));
    if (!cleaned) return null;
    return (
        authors.find(
            (a) =>
                (a.github !== null && unaccent(a.github) === cleaned) ||
                unaccent(a.name) === cleaned
        ) ?? null
    );
}
