import { renderDiff, type Layout, type Summary } from "./diff";

type Mode = "preview" | Layout;

interface State {
    t: number;
    name: string;
    base: number;
    ref: string;
    mode: Mode;
}

interface Position {
    name: string;
    index: number;
    fraction: number;
}

const view = document.getElementById("view") as HTMLIFrameElement;
const hidden = document.getElementById("hidden") as HTMLIFrameElement;
const before = document.getElementById("before") as HTMLIFrameElement;
const bar = document.getElementById("bar") as HTMLElement;
const count = document.getElementById("count") as HTMLElement;
const STYLE_ID = "live-preview";
const SETTLE_MS = 50;
const SETTLE_TRIES = 300;
const ANCHOR = 0.3;
const MODES: Mode[] = ["preview", "unified", "split"];
const STYLE = `#site-header,#page>footer,main>div.fixed{display:none!important}
main{padding-top:0!important}
html{scroll-behavior:auto!important}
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

const address = (path: string, t: number): string =>
    `/preview/draft/?url=${encodeURIComponent(`${location.origin}${path}?t=${t}`)}`;

const prose = (frame: HTMLIFrameElement): HTMLElement | null =>
    frame.contentDocument?.querySelector<HTMLElement>("article .prose") ?? null;

function scroller(): Element | null {
    const page = view.contentDocument;
    return page ? (page.scrollingElement ?? page.documentElement) : null;
}

function prepare(): void {
    const page = view.contentDocument;
    if (!page?.head)
        return;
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
    for (const button of bar.querySelectorAll("button"))
        button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    count.textContent = summary && current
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
    if (mode === "preview" || !base) {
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
        mode = state.mode;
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
        if (mode !== "preview")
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

view.addEventListener("load", prepare);
setInterval(prepare, 300);

const events = new EventSource("/__events");
events.addEventListener("change", (event) => void update(JSON.parse((event as MessageEvent<string>).data) as State));
events.addEventListener("pos", (event) => scrollTo(JSON.parse((event as MessageEvent<string>).data) as Position));
