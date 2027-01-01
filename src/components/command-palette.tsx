"use client";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { languageName, LOCALES, localizeHref, type Locale } from "@/i18n/config";
import { closeCommandPalette, openCommandPalette, useCommandPalette } from "@/lib/command-palette";
import { useLanguageSwitch } from "@/lib/language";
import { LanguageIcon } from "./lang-switch";
import { searchPagefind, type PagefindResultData } from "@/lib/pagefind";
import {
    authorParamValue,
    coAuthorsFor,
    isAuthorPrioritized,
    loadSearchIndex,
    matchAuthors,
    matchEntries,
    matchingAuthorIdsForEntry,
    PALETTE_CAPS,
    SCOPED_PALETTE_CAPS,
    textIcon,
    type Author,
    type Entry,
    type SearchIndex,
} from "@/lib/search-index";
import { currentTheme, toggleTheme } from "@/lib/theme";

type Group = "query" | "authors" | "zips" | "drafts" | "prs" | "external" | "pages" | "actions" | "text" | "languages";
const ICONS = {
    file: "M2 1.75C2 .784 2.784 0 3.75 0h6.586c.464 0 .909.184 1.237.513l2.914 2.914c.329.328.513.773.513 1.237v9.586A1.75 1.75 0 0 1 13.25 16h-9.5A1.75 1.75 0 0 1 2 14.25Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h9.5a.25.25 0 0 0 .25-.25V6h-2.75A1.75 1.75 0 0 1 9 4.25V1.5Zm6.75.062V4.25c0 .138.112.25.25.25h2.688l-.011-.013-2.914-2.914-.013-.011Z",
    pr: "M1.5 3.25a2.25 2.25 0 1 1 3 2.122v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.25 2.25 0 0 1 1.5 3.25Zm5.677-.177L9.573.677A.25.25 0 0 1 10 .854V2.5h1A2.5 2.5 0 0 1 13.5 5v5.628a2.251 2.251 0 1 1-1.5 0V5a1 1 0 0 0-1-1h-1v1.646a.25.25 0 0 1-.427.177L7.177 3.427a.25.25 0 0 1 0-.354ZM3.75 2.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm0 9.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm8.25.75a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Z",
    diff: "M1 1.75C1 .784 1.784 0 2.75 0h7.586c.464 0 .909.184 1.237.513l2.914 2.914c.329.328.513.773.513 1.237v9.586A1.75 1.75 0 0 1 13.25 16H2.75A1.75 1.75 0 0 1 1 14.25Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h10.5a.25.25 0 0 0 .25-.25V4.664a.25.25 0 0 0-.073-.177l-2.914-2.914a.25.25 0 0 0-.177-.073ZM8 3.25a.75.75 0 0 1 .75.75v1.5h1.5a.75.75 0 0 1 0 1.5h-1.5v1.5a.75.75 0 0 1-1.5 0V7h-1.5a.75.75 0 0 1 0-1.5h1.5V4A.75.75 0 0 1 8 3.25Zm-3 8a.75.75 0 0 1 .75-.75h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1-.75-.75Z",
    arrow: "M8.22 2.97a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042l2.97-2.97H3.75a.75.75 0 0 1 0-1.5h7.44L8.22 4.03a.75.75 0 0 1 0-1.06Z",
    sun: "M8 12a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm0-1.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm5.657-8.157a.75.75 0 0 1 0 1.061l-1.061 1.06a.749.749 0 0 1-1.275-.326.749.749 0 0 1 .215-.734l1.06-1.06a.75.75 0 0 1 1.06 0Zm-9.193 9.193a.75.75 0 0 1 0 1.06l-1.06 1.061a.75.75 0 1 1-1.061-1.06l1.06-1.061a.75.75 0 0 1 1.061 0ZM8 0a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0V.75A.75.75 0 0 1 8 0ZM3 8a.75.75 0 0 1-.75.75H.75a.75.75 0 0 1 0-1.5h1.5A.75.75 0 0 1 3 8Zm13 0a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1 0-1.5h1.5A.75.75 0 0 1 16 8Zm-8 5a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0v-1.5A.75.75 0 0 1 8 13Zm3.536-1.464a.75.75 0 0 1 1.06 0l1.061 1.06a.75.75 0 0 1-1.06 1.061l-1.061-1.06a.75.75 0 0 1 0-1.061ZM2.343 2.343a.75.75 0 0 1 1.061 0l1.06 1.061a.751.751 0 0 1-.018 1.042.751.751 0 0 1-1.042.018l-1.06-1.06a.75.75 0 0 1 0-1.06Z",
    moon: "M9.598 1.591a.749.749 0 0 1 .785-.175 7.001 7.001 0 1 1-8.967 8.967.75.75 0 0 1 .961-.96 5.5 5.5 0 0 0 7.046-7.046.75.75 0 0 1 .175-.786Zm1.616 1.945a7 7 0 0 1-7.678 7.678 5.499 5.499 0 1 0 7.678-7.678Z",
    person: "M10.561 8.073a6.005 6.005 0 0 1 3.432 5.142.75.75 0 1 1-1.498.07 4.5 4.5 0 0 0-8.99 0 .75.75 0 0 1-1.498-.07 6.004 6.004 0 0 1 3.431-5.142 3.999 3.999 0 1 1 5.123 0ZM10.5 5a2.5 2.5 0 1 0-5 0 2.5 2.5 0 0 0 5 0Z",
} as const;
type Octicon = keyof typeof ICONS;
type Icon = Octicon | "language" | "search";

type Item = {
    id: string;
    group: Group;
    icon?: Icon;
    author?: Author;
    authors?: Author[];
    matchedAuthorIds?: Set<string>;
    nested?: boolean;
    label: string;
    lead?: string;
    handle?: string;
    count?: number;
    keyBadge?: string;
    hint?: string;
    keywords?: string;
    current?: boolean;
    keepOpen?: boolean;
    excerpt?: string;
    run: () => void;
};

const PAGES = [
    { href: "/", key: "zips" },
    { href: "/drafts/", key: "drafts" },
    { href: "/new/", key: "new" },
    { href: "/prs/", key: "prs" },
    { href: "/external/", key: "external" },
    { href: "/upgrades/", key: "upgrades" },
] as const;

const GROUPS_DEFAULT: Group[] = ["query", "zips", "drafts", "prs", "external", "authors", "pages", "actions", "text"];
const GROUPS_AUTHORS_FIRST: Group[] = ["authors", "zips", "drafts", "prs", "external", "query", "pages", "actions", "text"];
const LANGUAGES: Group[] = ["languages"];
const MAX_TEXT = 6;
const TEXT_DEBOUNCE_MS = 120;
const EMPTY_INDEX: SearchIndex = { entries: [], authors: [], authorsById: new Map() };

export const isEditable = (el: EventTarget | null) =>
    el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

const unaccent = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
type View = "home" | "languages";
const firstOther = (locale: Locale): number => Math.max(0, LOCALES.findIndex((l) => l.id !== locale));

function initialFor(name: string): string {
    const clean = name.replace(/^@/, "").trim();
    return clean ? clean[0].toUpperCase() : "?";
}

export function AuthorAvatar({ author, size = 20 }: { author: Author; size?: number }) {
    if (author.avatar) {
        return (
            <img
                src={author.avatar}
                alt=""
                width={size}
                height={size}
                loading="lazy"
                decoding="async"
                style={{ width: size, height: size }}
                className="cmdk-avatar"
            />
        );
    }
    return (
        <span
            aria-hidden
            style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.45)) }}
            className="cmdk-avatar-fallback"
        >
            {initialFor(author.name)}
        </span>
    );
}

export function AvatarStack({
    authors,
    matchedIds,
    size = 18,
    max = 3,
}: {
    authors: Author[];
    matchedIds: Set<string>;
    size?: number;
    max?: number;
}) {
    if (!authors.length) return null;
    const ordered = [...authors].sort(
        (a, b) =>
            Number(matchedIds.has(b.id)) - Number(matchedIds.has(a.id)) ||
            Number(b.avatar !== null) - Number(a.avatar !== null)
    );
    const shown = ordered.slice(0, max);
    return (
        <span className="cmdk-stack" aria-hidden>
            {shown.map((a, idx) => (
                <span
                    key={a.id}
                    className="cmdk-stack-item"
                    style={{ zIndex: shown.length - idx }}
                    title={a.name}
                >
                    <AuthorAvatar author={a} size={size} />
                </span>
            ))}
        </span>
    );
}

export default function CommandPalette() {
    const { open, instant } = useCommandPalette();
    const t = useTranslations("Palette");
    const nav = useTranslations("Nav");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const switchTo = useLanguageSwitch();
    const [view, setView] = useState<View>("home");
    const [query, setQuery] = useState("");
    const [selectedAuthors, setSelectedAuthors] = useState<Author[]>([]);
    const [tokenArmed, setTokenArmed] = useState(false);
    const [active, setActive] = useState(0);
    const [index, setIndex] = useState<SearchIndex>(EMPTY_INDEX);
    const [text, setText] = useState<PagefindResultData[]>([]);
    const [pending, setPending] = useState(false);
    const listRef = useRef<HTMLDivElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const returnFocus = useRef<HTMLElement | null>(null);
    const fromHeight = useRef<number | null>(null);
    const resizing = useRef<Animation | null>(null);

    useEffect(() => {
        function onKey(e: globalThis.KeyboardEvent) {
            const k = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k";
            const slash = e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !open && !isEditable(e.target);
            if (!k && !slash)
                return;
            e.preventDefault();
            if (open)
                close();
            else
                openCommandPalette({ instant: true });
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open]);

    useEffect(() => {
        if (!open)
            return;
        returnFocus.current = document.activeElement as HTMLElement | null;
        let live = true;
        loadSearchIndex().then((data) => live && setIndex(data));
        return () => {
            live = false;
        };
    }, [open]);

    const selectedAuthorIds = selectedAuthors.map((a) => a.id);
    const hasAuthors = selectedAuthors.length > 0;
    const trimmed = query.trim();
    const q = trimmed.toLowerCase();

    useEffect(() => {
        if (!open || !q || q === "@" || hasAuthors || view !== "home") {
            setText([]);
            setPending(false);
            return;
        }
        let live = true;
        setPending(true);
        const timer = setTimeout(() => {
            searchPagefind(q, MAX_TEXT * 3)
                .then((res) => live && setText(res))
                .catch(() => live && setText([]))
                .finally(() => live && setPending(false));
        }, TEXT_DEBOUNCE_MS);
        return () => {
            live = false;
            clearTimeout(timer);
        };
    }, [open, q, hasAuthors, view]);

    function captureHeight() {
        fromHeight.current = panelRef.current?.offsetHeight ?? null;
        resizing.current?.cancel();
    }

    function close() {
        closeCommandPalette();
        setView("home");
        setQuery("");
        setSelectedAuthors([]);
        setTokenArmed(false);
        setActive(0);
        returnFocus.current?.focus({ preventScroll: true });
    }

    function show(next: View) {
        captureHeight();
        setView(next);
        setQuery("");
        setSelectedAuthors([]);
        setTokenArmed(false);
        setActive(next === "languages" ? firstOther(locale) : 0);
    }

    function addAuthor(author: Author) {
        if (selectedAuthors.some((a) => a.id === author.id)) return;
        captureHeight();
        setSelectedAuthors((prev) => [...prev, author]);
        setQuery("");
        setTokenArmed(false);
        setActive(0);
        requestAnimationFrame(() => inputRef.current?.focus());
    }

    function removeAuthor(id: string) {
        captureHeight();
        setSelectedAuthors((prev) => prev.filter((a) => a.id !== id));
        setTokenArmed(false);
        setActive(0);
        requestAnimationFrame(() => inputRef.current?.focus());
    }

    function removeLastAuthor() {
        captureHeight();
        setSelectedAuthors((prev) => prev.slice(0, -1));
        setTokenArmed(false);
        setActive(0);
        requestAnimationFrame(() => inputRef.current?.focus());
    }

    function clearAllAuthors() {
        captureHeight();
        setSelectedAuthors([]);
        setTokenArmed(false);
        setActive(0);
        requestAnimationFrame(() => inputRef.current?.focus());
    }

    useLayoutEffect(() => {
        const el = panelRef.current;
        const from = fromHeight.current;
        fromHeight.current = null;
        if (!open || !el || from === null)
            return;
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        listRef.current?.animate({ opacity: [0, 1] }, { duration: reduce ? 150 : 120, easing: EASE_OUT });
        const to = el.offsetHeight;
        if (!reduce && Math.abs(to - from) > 1)
            resizing.current = el.animate({ height: [`${from}px`, `${to}px`] }, { duration: 200, easing: EASE_OUT });
    }, [view, selectedAuthors.length, open]);

    const heading = (g: Group) =>
        g === "drafts" || g === "prs" || g === "external"
            ? nav(g)
            : g === "languages"
                ? t("switchLanguage")
                : g === "query"
                    ? t("allResults")
                    : t(g);
    const go = (href: string) => () => router.push(href);

    const authorPool = hasAuthors
        ? coAuthorsFor(index.entries, index.authorsById, selectedAuthorIds)
        : index.authors;
    const matchedAuthors = q
        ? matchAuthors(authorPool, trimmed, trimmed.startsWith("@") ? 6 : 3)
        : [];
    const authorsFirst = isAuthorPrioritized(trimmed, matchedAuthors);

    const matched: Entry[] = (!q && !hasAuthors) || trimmed === "@"
        ? []
        : matchEntries(
            index.entries,
            trimmed,
            hasAuthors ? SCOPED_PALETTE_CAPS : PALETTE_CAPS,
            selectedAuthorIds
        );

    const authorItems: Item[] = matchedAuthors.map((a) => ({
        id: `author:${a.id}`,
        group: "authors",
        author: a,
        label: a.name,
        handle: a.github && a.github.toLowerCase() !== a.name.toLowerCase() ? `@${a.github}` : undefined,
        count: a.total,
        keepOpen: true,
        run: () => addAuthor(a),
    }));

    const entryItems: Item[] = matched.map((e) => {
        const entryAuthors = e.authorIds
            .map((id) => index.authorsById.get(id))
            .filter((a): a is Author => Boolean(a));
        const matchedAuthorIds = matchingAuthorIdsForEntry(
            e,
            trimmed,
            index.authorsById,
            selectedAuthorIds
        );
        return {
            id: `${e.group}:${e.href}`,
            group: e.group,
            icon: e.icon,
            authors: entryAuthors,
            matchedAuthorIds,
            nested: e.nested,
            label: e.title,
            lead: e.lead,
            hint: e.hint,
            run: go(localizeHref(e.href, locale)),
        };
    });

    const pageItems: Item[] = hasAuthors
        ? []
        : PAGES
            .map((p) => ({ ...p, label: nav(p.key) }))
            .filter((p) => !q || p.label.toLowerCase().includes(q))
            .map((p) => ({ id: `page:${p.href}`, group: "pages", icon: "arrow", label: p.label, run: go(localizeHref(p.href, locale)) }));

    const dark = open && currentTheme() === "dark";
    const authorAction: Item = {
        id: "action:author",
        group: "actions",
        icon: "person",
        label: t("filterByAuthor"),
        keyBadge: "@",
        keywords: "author owner contributor person autor @ by",
        keepOpen: true,
        run: () => {
            setQuery("@");
            setActive(0);
            requestAnimationFrame(() => inputRef.current?.focus());
        },
    };
    const themeAction: Item = {
        id: "action:theme",
        group: "actions",
        icon: dark ? "sun" : "moon",
        label: nav(dark ? "toLight" : "toDark"),
        keywords: "theme",
        run: () => void toggleTheme(),
    };
    const languageAction: Item = {
        id: "action:language",
        group: "actions",
        icon: "language",
        label: t("switchLanguage"),
        keywords: LOCALES.map((l) => `${l.id} ${l.name} ${languageName(l.id, locale)}`).join(" "),
        keepOpen: true,
        run: () => show("languages"),
    };
    const actionItems = hasAuthors
        ? []
        : [...(!trimmed.startsWith("@") ? [authorAction] : []), themeAction, languageAction]
            .filter((a) => !q || unaccent(a.label).includes(unaccent(q)) || unaccent(a.keywords ?? "").includes(unaccent(q)));

    const shown = new Set(matched.map((e) => localizeHref(e.href, locale)));
    const textItems: Item[] = text
        .filter((r) => !shown.has(r.url))
        .slice(0, MAX_TEXT)
        .map((r) => ({
            id: `text:${r.url}`,
            group: "text",
            icon: textIcon(r.url),
            label: r.meta?.title ?? r.meta?.display_name ?? r.url,
            excerpt: r.excerpt,
            run: go(r.url),
        }));

    const languageItems: Item[] = LOCALES
        .map((l): Item => ({ id: `lang:${l.id}`, group: "languages", lead: l.code, label: l.name, current: l.id === locale, keywords: `${l.id} ${languageName(l.id, locale)}`, run: () => switchTo(l.id) }))
        .filter((a) => !q || unaccent(a.label).includes(unaccent(q)) || unaccent(a.keywords ?? "").includes(unaccent(q)));

    const searchParams = new URLSearchParams();
    for (const a of selectedAuthors) searchParams.append("author", authorParamValue(a));
    if (trimmed) searchParams.set("q", trimmed);
    const showQueryRow = Boolean(trimmed && trimmed !== "@");
    const queryItems: Item[] = showQueryRow
        ? [{
            id: "query",
            group: "query",
            icon: "search",
            label: trimmed,
            hint: t("allResults"),
            run: go(`${localizeHref("/search/", locale)}?${searchParams.toString()}`),
        }]
        : [];

    const activeGroups = view === "languages"
        ? LANGUAGES
        : authorsFirst
            ? GROUPS_AUTHORS_FIRST
            : GROUPS_DEFAULT;

    const items = view === "languages"
        ? languageItems
        : authorsFirst
            ? [...authorItems, ...entryItems, ...queryItems, ...pageItems, ...actionItems, ...textItems]
            : [...queryItems, ...entryItems, ...authorItems, ...pageItems, ...actionItems, ...textItems];

    const current = Math.min(active, Math.max(items.length - 1, 0));

    useEffect(() => {
        listRef.current?.querySelector("[data-active]")?.scrollIntoView({ block: "nearest" });
    }, [current, open, items.length]);

    function run(i: number) {
        const item = items[i];
        if (!item)
            return;
        if (!item.keepOpen)
            close();
        item.run();
    }

    function onInputKey(e: KeyboardEvent<HTMLInputElement>) {
        const n = items.length;
        if (e.key !== "Backspace" && tokenArmed)
            setTokenArmed(false);
        switch (e.key) {
            case "ArrowDown":
                e.preventDefault();
                if (n)
                    setActive((current + 1) % n);
                break;
            case "ArrowUp":
                e.preventDefault();
                if (n)
                    setActive((current - 1 + n) % n);
                break;
            case "Tab":
                if (items[current]?.group === "authors" && items[current]?.author) {
                    e.preventDefault();
                    addAuthor(items[current].author);
                } else {
                    e.preventDefault();
                }
                break;
            case "Enter":
                if (e.nativeEvent.isComposing)
                    break;
                e.preventDefault();
                run(current);
                break;
            case "Escape":
                e.preventDefault();
                if (view === "languages")
                    show("home");
                else if (query)
                    setQuery("");
                else if (hasAuthors)
                    removeLastAuthor();
                else
                    close();
                break;
            case "Backspace":
                if (view === "languages" && !query) {
                    show("home");
                } else if (view === "home" && !query && hasAuthors) {
                    e.preventDefault();
                    if (tokenArmed)
                        removeLastAuthor();
                    else
                        setTokenArmed(true);
                }
                break;
        }
    }

    if (!open)
        return null;

    const currentItem = items[current];

    return (
        <div className="cmdk" data-instant={instant || undefined}>
            <div className="cmdk-scrim" onPointerDown={close} />
            <div ref={panelRef} role="dialog" aria-modal="true" aria-label={t("label")} className="cmdk-panel">
                <div className="cmdk-search" data-has-tokens={hasAuthors || undefined}>
                    {view === "languages" ? (
                        <button type="button" className="cmdk-back" aria-label={t("back")} onClick={() => show("home")}>
                            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden>
                                <path d="M10 3L5 8l5 5" />
                            </svg>
                        </button>
                    ) : <SearchIcon />}
                    {view === "home" && selectedAuthors.map((author, idx) => (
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
                                aria-label={t("removeAuthorLabel", { name: author.name })}
                                onClick={() => removeAuthor(author.id)}
                            >
                                <ClearIcon />
                            </button>
                        </span>
                    ))}
                    <input
                        ref={inputRef}
                        autoFocus
                        role="combobox"
                        aria-expanded="true"
                        aria-controls="cmdk-list"
                        aria-activedescendant={currentItem ? `cmdk-${current}` : undefined}
                        aria-label={t("label")}
                        value={query}
                        placeholder={
                            view === "languages"
                                ? t("switchLanguage")
                                : selectedAuthors.length === 1
                                    ? t("searchByAuthor", { name: selectedAuthors[0].name })
                                    : hasAuthors
                                        ? t("placeholder")
                                        : t("placeholder")
                        }
                        spellCheck={false}
                        autoComplete="off"
                        autoCorrect="off"
                        enterKeyHint={view === "home" && q ? "search" : "go"}
                        onChange={(e) => {
                            setQuery(e.target.value);
                            setTokenArmed(false);
                            setActive(0);
                        }}
                        onKeyDown={onInputKey}
                    />
                    {(query || hasAuthors) && (
                        <button
                            type="button"
                            className="cmdk-clear"
                            aria-label={t("clear")}
                            onClick={() => {
                                setQuery("");
                                if (hasAuthors) clearAllAuthors();
                                setActive(0);
                                inputRef.current?.focus();
                            }}
                        >
                            <ClearIcon />
                        </button>
                    )}
                </div>
                <div ref={listRef} id="cmdk-list" role="listbox" aria-label={t("label")} className="cmdk-list">
                    {activeGroups.map((group) => {
                        const rows = items.map((item, i) => ({ item, i })).filter((r) => r.item.group === group);
                        if (!rows.length)
                            return null;
                        return (
                            <div key={group} role="group" aria-label={heading(group)}>
                                {group !== "languages" && group !== "query" && (
                                    <div className="cmdk-heading" aria-hidden>{heading(group)}</div>
                                )}
                                {rows.map(({ item, i }) => (
                                    <div
                                        key={item.id}
                                        id={`cmdk-${i}`}
                                        role="option"
                                        aria-selected={i === current}
                                        aria-current={item.current || undefined}
                                        data-active={i === current || undefined}
                                        data-nested={item.nested || undefined}
                                        className={`cmdk-item${item.author ? " cmdk-author-row" : ""}`}
                                        onPointerMove={() => i !== current && setActive(i)}
                                        onClick={() => run(i)}
                                    >
                                        {item.author && <AuthorAvatar author={item.author} size={22} />}
                                        {item.icon && <RowIcon icon={item.icon} />}
                                        {item.lead && <span className="cmdk-lead">{item.lead}</span>}
                                        {item.author ? (
                                            <span className="cmdk-author-meta">
                                                <span className="cmdk-label">{item.label}</span>
                                                {item.handle && <span className="cmdk-handle">{item.handle}</span>}
                                            </span>
                                        ) : (
                                            <span className="cmdk-text">
                                                <span className="cmdk-label">{item.label}</span>
                                                {item.excerpt && <span className="cmdk-excerpt" dangerouslySetInnerHTML={{ __html: item.excerpt }} />}
                                            </span>
                                        )}
                                        {item.authors && item.authors.length > 0 && (
                                            <AvatarStack
                                                authors={item.authors}
                                                matchedIds={item.matchedAuthorIds ?? new Set()}
                                                size={18}
                                            />
                                        )}
                                        {item.count !== undefined && <span className="cmdk-counts">{item.count}</span>}
                                        {item.author && i === current && <span className="cmdk-key-badge">{t("filterBadge")}</span>}
                                        {item.keyBadge && <span className="cmdk-key-badge font-mono">{item.keyBadge}</span>}
                                        {item.hint && <span className="cmdk-hint">{item.hint}</span>}
                                        {item.current && (
                                            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="cmdk-check" aria-hidden>
                                                <path d="M3.5 8.5l3 3 6-7" />
                                            </svg>
                                        )}
                                    </div>
                                ))}
                            </div>
                        );
                    })}
                    {items.length === 0 && !pending && (
                        <p className="cmdk-empty">{t("noResults", { query: trimmed })}</p>
                    )}
                </div>
                <footer className="cmdk-foot" aria-hidden>
                    <span><kbd>↑</kbd><kbd>↓</kbd> {t("move")}</span>
                    <span>
                        <kbd>↵</kbd> {t(view === "languages" ? "choose" : currentItem?.group === "authors" ? "filter" : "select")}
                    </span>
                    {hasAuthors ? (
                        <span><kbd>⌫</kbd> {t("removeAuthor")}</span>
                    ) : (
                        <span><kbd>esc</kbd> {t(view === "languages" ? "back" : "close")}</span>
                    )}
                </footer>
            </div>
        </div>
    );
}

export function ClearIcon() {
    return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="h-3 w-3" aria-hidden>
            <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
        </svg>
    );
}

export function RowIcon({ icon }: { icon: Icon }) {
    if (icon === "language")
        return <LanguageIcon className="cmdk-icon cmdk-stroke" />;
    if (icon === "search")
        return <SearchIcon className="cmdk-icon cmdk-stroke" />;
    return (
        <svg viewBox="0 0 16 16" className="cmdk-icon" data-icon={icon} aria-hidden>
            <path d={ICONS[icon]} />
        </svg>
    );
}

export function SearchIcon({ className = "h-3.5 w-3.5 shrink-0" }: { className?: string }) {
    return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className={className} aria-hidden>
            <circle cx="7" cy="7" r="4.25" />
            <path d="m10.25 10.25 3 3" />
        </svg>
    );
}

export function CommandPaletteTrigger() {
    const t = useTranslations("Palette");
    const [mod, setMod] = useState<string | null>(null);
    useEffect(() => {
        setMod(/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl ");
    }, []);
    return (
        <button type="button" className="cmdk-trigger" aria-label={t("open")} aria-keyshortcuts="Meta+K Control+K" onClick={() => openCommandPalette()}>
            <SearchIcon />
            <span className="cmdk-trigger-label">{t("open")}</span>
            <kbd style={{ visibility: mod ? undefined : "hidden" }}>{mod ?? "⌘"}K</kbd>
        </button>
    );
}
