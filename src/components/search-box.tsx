"use client";
import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { AuthorAvatar, AvatarStack, ClearIcon, RowIcon } from "@/components/command-palette";
import { localizeHref, type Locale } from "@/i18n/config";
import Link from "@/i18n/link";
import { searchPagefind, type PagefindResultData } from "@/lib/pagefind";
import {
    authorParamValue,
    findAuthorByParam,
    loadSearchIndex,
    matchEntries,
    matchingAuthorIdsForEntry,
    PAGE_CAPS,
    textIcon,
    type Author,
    type EntryIcon,
    type SearchIndex,
} from "@/lib/search-index";
export type { PagefindResultData };

const DEBOUNCE_MS = 150;
const MAX_TEXT = 25;
const EMPTY_INDEX: SearchIndex = { entries: [], authors: [], authorsById: new Map() };

export default function SearchBox() {
    const params = useSearchParams();
    const param = params.get("q") ?? "";
    const authorParamsKey = params.getAll("author").join("\0");
    const authorParams = useMemo(() => (authorParamsKey ? authorParamsKey.split("\0") : []), [authorParamsKey]);
    const t = useTranslations("Search");
    const palette = useTranslations("Palette");
    const nav = useTranslations("Nav");
    const locale = useLocale() as Locale;
    const [query, setQuery] = useState(param);
    const [selectedAuthors, setSelectedAuthors] = useState<Author[]>([]);
    const [tokenArmed, setTokenArmed] = useState(false);
    const [index, setIndex] = useState<SearchIndex>(EMPTY_INDEX);
    const [text, setText] = useState<PagefindResultData[]>([]);
    const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");

    useEffect(() => {
        setQuery((typed) => (typed.trim() === param ? typed : param));
    }, [param]);

    useEffect(() => {
        let live = true;
        loadSearchIndex().then((data) => {
            if (!live) return;
            setIndex(data);
            if (authorParams.length) {
                const resolved: Author[] = [];
                const seen = new Set<string>();
                for (const raw of authorParams) {
                    const match = findAuthorByParam(data.authors, raw);
                    if (match && !seen.has(match.id)) {
                        seen.add(match.id);
                        resolved.push(match);
                    }
                }
                setSelectedAuthors(resolved);
            }
        });
        return () => {
            live = false;
        };
    }, [authorParams]);

    const selectedAuthorIds = selectedAuthors.map((a) => a.id);
    const hasAuthors = selectedAuthors.length > 0;
    const trimmed = query.trim();
    const q = trimmed.toLowerCase();

    useEffect(() => {
        let live = true;
        if (q && !hasAuthors)
            setState("loading");
        const timer = setTimeout(() => {
            const url = new URL(window.location.href);
            const authorVals = selectedAuthors.map(authorParamValue);
            const currentAuthorVals = url.searchParams.getAll("author");
            const urlChanged =
                (url.searchParams.get("q") ?? "") !== trimmed ||
                currentAuthorVals.length !== authorVals.length ||
                currentAuthorVals.some((v, i) => v !== authorVals[i]);
            if (urlChanged) {
                if (trimmed) url.searchParams.set("q", trimmed);
                else url.searchParams.delete("q");
                url.searchParams.delete("author");
                for (const v of authorVals) url.searchParams.append("author", v);
                window.history.replaceState(null, "", url);
            }
            if (!q || hasAuthors) {
                setText([]);
                setState(hasAuthors ? "done" : "idle");
                return;
            }
            searchPagefind(q, MAX_TEXT)
                .then((res) => {
                    if (!live) return;
                    setText(res);
                    setState("done");
                })
                .catch(() => {
                    if (!live) return;
                    setText([]);
                    setState("error");
                });
        }, DEBOUNCE_MS);
        return () => {
            live = false;
            clearTimeout(timer);
        };
    }, [hasAuthors, q, selectedAuthors, trimmed]);

    const matched = q || hasAuthors
        ? matchEntries(index.entries, trimmed, PAGE_CAPS, selectedAuthorIds)
        : [];
    const shown = new Set(matched.map((e) => localizeHref(e.href, locale)));
    const groups = (["zips", "drafts", "prs", "external"] as const)
        .map((g) => ({ g, rows: matched.filter((e) => e.group === g) }))
        .filter((x) => x.rows.length);
    const inText = text.filter((r) => !shown.has(r.url));
    const status = !q && !hasAuthors
        ? null
        : state === "error"
            ? <p className="cmdk-empty text-warn">{t("indexMissing")}</p>
            : state === "loading" && !inText.length
                ? <p className="cmdk-empty">{t("searching")}</p>
                : state === "done" && !matched.length && !inText.length
                    ? <p className="cmdk-empty">{t("noResults", { query: trimmed || selectedAuthors.map((a) => a.name).join(", ") })}</p>
                    : null;

    function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
        if (e.key !== "Backspace" && tokenArmed) setTokenArmed(false);
        if (e.key === "Backspace" && !query && hasAuthors) {
            e.preventDefault();
            if (tokenArmed) {
                setSelectedAuthors((prev) => prev.slice(0, -1));
                setTokenArmed(false);
            } else {
                setTokenArmed(true);
            }
        }
    }

    return (
        <div className="mt-4 max-w-3xl">
            <form role="search" onSubmit={(e) => e.preventDefault()}>
                <div className="search-field">
                    {selectedAuthors.map((author, idx) => (
                        <span
                            key={author.id}
                            className="cmdk-token"
                            data-armed={(tokenArmed && idx === selectedAuthors.length - 1) || undefined}
                        >
                            <AuthorAvatar author={author} size={18} />
                            <span className="cmdk-token-name">{author.name}</span>
                            <button
                                type="button"
                                className="cmdk-token-x"
                                aria-label={palette("removeAuthorLabel", { name: author.name })}
                                onClick={() => {
                                    setSelectedAuthors((prev) => prev.filter((a) => a.id !== author.id));
                                    setTokenArmed(false);
                                }}
                            >
                                <ClearIcon />
                            </button>
                        </span>
                    ))}
                    <input
                        type="search"
                        value={query}
                        onChange={(e) => {
                            setQuery(e.target.value);
                            setTokenArmed(false);
                        }}
                        onKeyDown={onKeyDown}
                        placeholder={
                            selectedAuthors.length === 1
                                ? palette("searchByAuthor", { name: selectedAuthors[0].name })
                                : t("placeholder")
                        }
                        aria-label={t("label")}
                        autoFocus={!param && !authorParams.length}
                        enterKeyHint="search"
                        className="search-field-input"
                    />
                </div>
            </form>

            <div className="mt-3">
                {groups.map(({ g, rows }) => (
                    <Section key={g} heading={g === "zips" ? palette("zips") : nav(g)}>
                        {rows.map((e) => {
                            const rowAuthors = e.authorIds
                                .map((id) => index.authorsById.get(id))
                                .filter((a): a is Author => Boolean(a));
                            const matchedIds = matchingAuthorIdsForEntry(
                                e,
                                trimmed,
                                index.authorsById,
                                selectedAuthorIds
                            );
                            return (
                                <Row
                                    key={e.href}
                                    href={e.href}
                                    icon={e.icon}
                                    nested={e.nested}
                                    lead={e.lead}
                                    label={e.title}
                                    authors={rowAuthors}
                                    matchedAuthorIds={matchedIds}
                                    hint={e.hint}
                                />
                            );
                        })}
                    </Section>
                ))}
                {inText.length > 0 && (
                    <div className="results-text mt-2">
                        <Section heading={palette("text")}>
                            {inText.map((r) => (
                                <Row
                                    key={r.url}
                                    href={r.url}
                                    icon={textIcon(r.url)}
                                    label={r.meta?.title ?? r.meta?.display_name ?? r.url}
                                    path
                                    excerpt={r.excerpt}
                                />
                            ))}
                        </Section>
                    </div>
                )}
                {status}
            </div>
        </div>
    );
}

function Section({ heading, children }: { heading: string; children: ReactNode }) {
    return (
        <section className="results-section" aria-label={heading}>
            <h2 className="cmdk-heading">{heading}</h2>
            {children}
        </section>
    );
}

function Row({ href, icon, nested, lead, label, authors, matchedAuthorIds, hint, path, excerpt }: {
    href: string;
    icon: EntryIcon;
    nested?: boolean;
    lead?: string;
    label: string;
    authors?: Author[];
    matchedAuthorIds?: Set<string>;
    hint?: string;
    path?: boolean;
    excerpt?: string;
}) {
    return (
        <Link href={href} className="cmdk-item results-row" data-nested={nested || undefined}>
            <RowIcon icon={icon} />
            {lead && <span className="cmdk-lead">{lead}</span>}
            <span className="cmdk-text">
                <span className="cmdk-label">{label}</span>
                {path && <span className="results-path">{href}</span>}
                {excerpt && <span className="cmdk-excerpt" dangerouslySetInnerHTML={{ __html: excerpt }} />}
            </span>
            {authors && authors.length > 0 && (
                <AvatarStack authors={authors} matchedIds={matchedAuthorIds ?? new Set()} size={18} />
            )}
            {hint && <span className="cmdk-hint">{hint}</span>}
        </Link>
    );
}
