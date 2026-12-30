import { renderDiff, type Layout, type Summary } from "./diff";
import { applyHighlights, clearHighlights, collectRanges, scrollRangeIntoView } from "./find";

type Mode = "preview" | Layout;

interface State {
    t: number;
    name: string;
    base: number;
    ref: string;
    mode: Mode;
    hasDiff: boolean;
}

interface Position {
    name: string;
    index: number;
    fraction: number;
}

interface MenuItem {
    label: string;
    shortcut?: string;
    disabled?: boolean;
    action: () => void;
}

const view = document.getElementById("view") as HTMLIFrameElement;
const hidden = document.getElementById("hidden") as HTMLIFrameElement;
const before = document.getElementById("before") as HTMLIFrameElement;
const bar = document.getElementById("bar") as HTMLElement;
const count = document.getElementById("count") as HTMLElement;
const findBar = document.getElementById("find") as HTMLElement;
const findInput = document.getElementById("find-input") as HTMLInputElement;
const findCount = document.getElementById("find-count") as HTMLElement;
const findCase = document.getElementById("find-case") as HTMLButtonElement;
const findPrev = document.getElementById("find-prev") as HTMLButtonElement;
const findNext = document.getElementById("find-next") as HTMLButtonElement;
const findClose = document.getElementById("find-close") as HTMLButtonElement;
const menu = document.getElementById("menu") as HTMLElement;

const STYLE_ID = "live-preview";
const SETTLE_MS = 50;
const SETTLE_TRIES = 300;
const ANCHOR = 0.3;
const MODES: Mode[] = ["preview", "unified", "split"];
const IN_WEBVIEW = window.self !== window.top;
const MAC = /Mac|iPhone|iPad/i.test(navigator.platform);
const MOD_LABEL = MAC ? "\u2318" : "Ctrl+";
const STYLE = `#site-header,#page>footer,main>div.fixed{display:none!important}
main{padding-top:0!important}
html{scroll-behavior:auto!important}
article{user-select:text;-webkit-user-select:text}
::highlight(zk-find){background:rgba(255,208,0,.35);color:inherit}
::highlight(zk-find-current){background:rgba(255,140,0,.65);color:inherit}
.zk-ins-block{background:rgba(46,160,67,.14);box-shadow:-4px 0 0 rgba(46,160,67,.75);border-radius:2px}
.zk-del-block{background:rgba(248,81,73,.12);box-shadow:-4px 0 0 rgba(248,81,73,.75);border-radius:2px}
.zk-ins{background:rgba(46,160,67,.38);border-radius:2px}
.zk-del{background:rgba(248,81,73,.38);border-radius:2px;text-decoration:line-through}
article.zk-split{max-width:min(152ch,100%)!important}
article.zk-split .prose,article.zk-split .prose>*{max-width:none!important}
:root:has(article.zk-split) aside{display:none!important}
.zk-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:2.5rem;align-items:start}
.zk-cell{min-width:0}
.zk-cell>*{margin-left:0!important;margin-right:0!important}`;

const wired = new WeakSet<Document>();

const address = (path: string, t: number): string =>
    `/preview/draft/?url=${encodeURIComponent(`${location.origin}${path}?t=${t}`)}`;

const prose = (frame: HTMLIFrameElement): HTMLElement | null =>
    frame.contentDocument?.querySelector<HTMLElement>("article .prose") ?? null;

const article = (): HTMLElement | null =>
    view.contentDocument?.querySelector<HTMLElement>("article") ?? null;

function scroller(): Element | null {
    const page = view.contentDocument;
    return page ? (page.scrollingElement ?? page.documentElement) : null;
}

function isEditable(target: EventTarget | null): boolean {
    if (!(target instanceof Element))
        return false;
    return Boolean(target.closest("input,textarea,select,[contenteditable]"));
}

function selectedText(): string {
    return view.contentWindow?.getSelection()?.toString() ?? "";
}

function copyText(text: string): void {
    if (!text)
        return;
    void fetch("/__copy", { method: "POST", body: text });
    if (navigator.clipboard?.writeText)
        void navigator.clipboard.writeText(text).catch(() => {});
}

function openExternal(href: string): void {
    void fetch("/__open", { method: "POST", body: href });
}

function selectAll(): void {
    const page = view.contentDocument;
    const win = view.contentWindow;
    const root = article() ?? page?.body;
    if (!page || !win || !root)
        return;
    const range = page.createRange();
    range.selectNodeContents(root);
    const selection = win.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
}

let matchCase = false;
let matches: Range[] = [];
let matchIndex = 0;

function updateFindStatus(): void {
    if (!findInput.value) {
        findCount.textContent = "";
        return;
    }
    findCount.textContent = matches.length > 0
        ? `${matchIndex + 1} of ${matches.length}`
        : "No matches";
}

function runFind(scroll: boolean): void {
    const root = article();
    const win = view.contentWindow;
    const query = findInput.value;
    if (!root || !win || !query) {
        matches = [];
        matchIndex = 0;
        clearHighlights(win);
        updateFindStatus();
        return;
    }
    matches = collectRanges(root, query, matchCase);
    if (matches.length === 0) {
        matchIndex = 0;
        clearHighlights(win);
        updateFindStatus();
        return;
    }
    if (matchIndex >= matches.length)
        matchIndex = 0;
    applyHighlights(win, matches, matchIndex);
    updateFindStatus();
    if (scroll)
        scrollRangeIntoView(win, matches[matchIndex]);
}

function stepMatch(delta: number): void {
    if (!findInput.value)
        return;
    if (matches.length === 0) {
        runFind(true);
        return;
    }
    matchIndex = (matchIndex + delta + matches.length) % matches.length;
    applyHighlights(view.contentWindow, matches, matchIndex);
    updateFindStatus();
    scrollRangeIntoView(view.contentWindow, matches[matchIndex]);
}

function openFind(seed?: string): void {
    hideMenu();
    const initial = seed ?? selectedText().trim();
    if (initial && !initial.includes("\n") && initial.length <= 200)
        findInput.value = initial;
    findBar.hidden = false;
    window.focus();
    findInput.focus();
    findInput.select();
    matchIndex = 0;
    runFind(true);
}

function closeFind(): void {
    findBar.hidden = true;
    matches = [];
    matchIndex = 0;
    clearHighlights(view.contentWindow);
    findCount.textContent = "";
    view.contentWindow?.focus();
}

function hideMenu(): void {
    menu.hidden = true;
    menu.replaceChildren();
}

function showMenu(x: number, y: number, items: Array<MenuItem | "sep">): void {
    menu.replaceChildren();
    for (const item of items) {
        if (item === "sep") {
            menu.append(document.createElement("hr"));
            continue;
        }
        const button = document.createElement("button");
        button.type = "button";
        button.disabled = Boolean(item.disabled);
        const label = document.createElement("span");
        label.textContent = item.label;
        button.append(label);
        if (item.shortcut) {
            const key = document.createElement("span");
            key.className = "key";
            key.textContent = item.shortcut;
            button.append(key);
        }
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", () => {
            hideMenu();
            item.action();
        });
        menu.append(button);
    }
    menu.hidden = false;
    const rect = menu.getBoundingClientRect();
    const left = Math.max(6, Math.min(x, window.innerWidth - rect.width - 6));
    const top = Math.max(6, Math.min(y, window.innerHeight - rect.height - 6));
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
}

function handleKeydown(event: KeyboardEvent): void {
    const mod = (event.metaKey || event.ctrlKey) && !event.altKey;
    const key = event.key.toLowerCase();
    if (mod && !event.shiftKey && key === "f") {
        event.preventDefault();
        event.stopPropagation();
        openFind();
        return;
    }
    if (event.key === "F3" || (mod && key === "g")) {
        if (!findBar.hidden || findInput.value) {
            event.preventDefault();
            event.stopPropagation();
            stepMatch(event.shiftKey ? -1 : 1);
        }
        return;
    }
    if (event.key === "Escape") {
        if (!menu.hidden) {
            event.preventDefault();
            hideMenu();
        }
        else if (!findBar.hidden) {
            event.preventDefault();
            closeFind();
        }
        return;
    }
    if (isEditable(event.target))
        return;
    if (mod && !event.shiftKey && key === "c") {
        const text = selectedText();
        if (text) {
            event.preventDefault();
            copyText(text);
        }
        return;
    }
    if (mod && !event.shiftKey && key === "a") {
        event.preventDefault();
        selectAll();
    }
}

function wirePage(page: Document): void {
    if (!IN_WEBVIEW || wired.has(page))
        return;
    wired.add(page);
    page.addEventListener("keydown", handleKeydown, true);
    page.addEventListener("copy", () => {
        const text = selectedText();
        if (text)
            copyText(text);
    });
    page.addEventListener("mousedown", () => hideMenu());
    page.addEventListener("scroll", () => hideMenu(), { passive: true });
    page.addEventListener("click", (event) => {
        if (event.defaultPrevented || event.button !== 0 || selectedText())
            return;
        const link = (event.target as Element | null)?.closest<HTMLAnchorElement>("a[href]");
        if (!link || !/^https?:\/\//i.test(link.href) || link.origin === location.origin)
            return;
        event.preventDefault();
        openExternal(link.href);
    });
    page.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        const selection = selectedText();
        const link = (event.target as Element | null)?.closest<HTMLAnchorElement>("a[href]");
        const items: Array<MenuItem | "sep"> = [
            { label: "Copy", shortcut: `${MOD_LABEL}C`, disabled: !selection, action: () => copyText(selection) },
        ];
        if (link) {
            items.push({ label: "Copy Link", action: () => copyText(link.href) });
            if (/^https?:\/\//i.test(link.href) && link.origin !== location.origin)
                items.push({ label: "Open Link", action: () => openExternal(link.href) });
        }
        items.push(
            "sep",
            { label: "Select All", shortcut: `${MOD_LABEL}A`, action: () => selectAll() },
            { label: "Find", shortcut: `${MOD_LABEL}F`, action: () => openFind(selection.trim()) },
        );
        const frameRect = view.getBoundingClientRect();
        showMenu(frameRect.left + event.clientX, frameRect.top + event.clientY, items);
    });
}

function prepare(): void {
    const page = view.contentDocument;
    if (!page?.head)
        return;
    document.documentElement.classList.toggle("dark", page.documentElement.classList.contains("dark"));
    wirePage(page);
    prose(view)?.closest("article")?.classList.toggle("zk-split", mode === "split");
    if (page.getElementById(STYLE_ID))
        return;
    const style = page.createElement("style");
    style.id = STYLE_ID;
    style.textContent = STYLE;
    page.head.appendChild(style);
}

function rendered(frame: HTMLIFrameElement): Promise<HTMLElement> {
    return new Promise((done, fail) => {
        let last = "";
        let calm = 0;
        let tries = 0;
        const timer = setInterval(() => {
            const body = prose(frame);
            const now = body ? body.innerHTML : "";
            calm = now && now === last ? calm + 1 : 0;
            last = now;
            if (body && calm >= 2) {
                clearInterval(timer);
                done(body);
            }
            else if (++tries > SETTLE_TRIES) {
                clearInterval(timer);
                fail(new Error("The draft did not render"));
            }
        }, SETTLE_MS);
    });
}

function replaceChanged(target: HTMLElement, source: HTMLElement): void {
    const page = target.ownerDocument;
    const old = [...target.children];
    const next = [...source.children];
    let start = 0;
    while (start < old.length && start < next.length && old[start].outerHTML === next[start].outerHTML)
        start++;
    let oldEnd = old.length - 1;
    let nextEnd = next.length - 1;
    while (oldEnd >= start && nextEnd >= start && old[oldEnd].outerHTML === next[nextEnd].outerHTML) {
        oldEnd--;
        nextEnd--;
    }
    if (start > oldEnd && start > nextEnd)
        return;
    const anchor = old[oldEnd + 1] ?? null;
    for (let i = start; i <= oldEnd; i++)
        old[i].remove();
    for (const block of next.slice(start, nextEnd + 1))
        target.insertBefore(page.importNode(block, true), anchor);
}

function replaceHeader(): void {
    const page = view.contentDocument;
    const head = page?.querySelector("article > header");
    const next = hidden.contentDocument?.querySelector("article > header");
    if (!page || !head || !next || head.children.length !== next.children.length)
        return;
    [...head.children].forEach((part, i) => {
        const other = next.children[i];
        if (part.tagName !== "BUTTON" && !part.querySelector("button") && part.outerHTML !== other.outerHTML)
            part.replaceWith(page.importNode(other, true));
    });
}

let running = false;
let queued: State | null = null;
let current: State | null = null;
let shown = "";
let wanted: Position | null = null;
let mode: Mode = "preview";
let latest: HTMLElement | null = null;
let base: HTMLElement | null = null;
let baseKey = "";

function describe(summary: Summary | null): void {
    bar.hidden = !current?.hasDiff;
    for (const button of bar.querySelectorAll("button"))
        button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    count.textContent = summary && current?.hasDiff
        ? `${summary.changed} changed, ${summary.added} added, ${summary.removed} removed since ${current.ref}`
        : "";
}

function scrollTo(position: Position): void {
    wanted = position;
    const body = prose(view);
    const scroll = scroller();
    const frame = view.contentWindow;
    if (!body || !scroll || !frame || position.name !== shown)
        return;
    const start = scroll.scrollTop;
    const top = (element: Element): number => element.getBoundingClientRect().top + start;
    const headings = [...body.querySelectorAll("h1,h2,h3,h4,h5,h6")].filter((heading) => !heading.closest(".zk-old"));
    const from = headings[position.index];
    if (position.index >= 0 && !from)
        return;
    const to = headings[position.index + 1];
    const first = from ? top(from) : top(body);
    const last = to ? top(to) : top(body) + body.offsetHeight;
    scroll.scrollTop = first + position.fraction * (last - first) - frame.innerHeight * ANCHOR;
}

async function loadBase(state: State): Promise<void> {
    const wantedKey = `${state.name}:${state.base}:${state.ref}`;
    if (wantedKey === baseKey && base)
        return;
    const path = `/__base/${encodeURIComponent(state.name)}`;
    const found = await fetch(`${path}?t=${state.base}`).then((response) => response.ok, () => false);
    if (!found) {
        base = document.createElement("div");
    }
    else {
        before.src = address(path, state.base);
        base = (await rendered(before)).cloneNode(true) as HTMLElement;
        before.src = "about:blank";
    }
    baseKey = wantedKey;
}

function paint(): void {
    const body = prose(view);
    if (!body || !latest)
        return;
    prepare();
    const scroll = scroller();
    const kept = scroll?.scrollTop ?? 0;
    if (mode === "preview" || !current?.hasDiff || !base) {
        replaceChanged(body, latest);
        describe(null);
    }
    else {
        const diff = renderDiff(base, latest, mode);
        replaceChanged(body, diff.body);
        describe(diff.summary);
    }
    if (scroll)
        scroll.scrollTop = kept;
    if (wanted)
        scrollTo(wanted);
    if (!findBar.hidden && findInput.value)
        runFind(false);
}

async function update(state: State): Promise<void> {
    if (!state.name)
        return;
    if (running) {
        queued = state;
        return;
    }
    running = true;
    try {
        const previous = current;
        current = state;
        mode = state.hasDiff ? state.mode : "preview";
        const path = `/__draft/${encodeURIComponent(state.name)}`;
        if (state.name !== shown || !prose(view) || !latest) {
            shown = state.name;
            latest = null;
            view.src = address(path, state.t);
            latest = (await rendered(view)).cloneNode(true) as HTMLElement;
        }
        else if (!previous || previous.t !== state.t) {
            hidden.src = address(path, state.t);
            latest = (await rendered(hidden)).cloneNode(true) as HTMLElement;
            replaceHeader();
        }
        if (mode !== "preview" && state.hasDiff)
            await loadBase(state);
        paint();
    }
    catch (error) {
        console.warn(error);
    }
    finally {
        running = false;
        if (queued) {
            const next = queued;
            queued = null;
            void update(next);
        }
    }
}

for (const wantedMode of MODES) {
    const button = document.createElement("button");
    button.dataset.mode = wantedMode;
    button.textContent = wantedMode[0].toUpperCase() + wantedMode.slice(1);
    button.addEventListener("click", () => void fetch("/__mode", { method: "POST", body: wantedMode }));
    bar.insertBefore(button, count);
}
describe(null);

findInput.addEventListener("input", () => {
    matchIndex = 0;
    runFind(true);
});
findInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
        event.preventDefault();
        stepMatch(event.shiftKey ? -1 : 1);
    }
    else if (event.key === "Escape") {
        event.preventDefault();
        closeFind();
    }
});
findCase.addEventListener("click", () => {
    matchCase = !matchCase;
    findCase.setAttribute("aria-pressed", String(matchCase));
    matchIndex = 0;
    runFind(true);
    findInput.focus();
});
findPrev.addEventListener("click", () => stepMatch(-1));
findNext.addEventListener("click", () => stepMatch(1));
findClose.addEventListener("click", () => closeFind());

if (IN_WEBVIEW) {
    document.addEventListener("keydown", handleKeydown, true);
    document.addEventListener("mousedown", (event) => {
        if (!menu.hidden && !menu.contains(event.target as Node))
            hideMenu();
    });
    window.addEventListener("blur", () => hideMenu());
}

view.addEventListener("load", prepare);
setInterval(prepare, 300);

const events = new EventSource("/__events");
events.addEventListener("change", (event) => void update(JSON.parse((event as MessageEvent<string>).data) as State));
events.addEventListener("pos", (event) => scrollTo(JSON.parse((event as MessageEvent<string>).data) as Position));
if (IN_WEBVIEW)
    events.addEventListener("find", () => openFind());
