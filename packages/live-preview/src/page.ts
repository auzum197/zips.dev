interface State {
    t: number;
    name: string;
}

interface Position {
    name: string;
    index: number;
    fraction: number;
}

const view = document.getElementById("view") as HTMLIFrameElement;
const hidden = document.getElementById("hidden") as HTMLIFrameElement;
const CHROME = "#site-header,#page>footer,main>div.fixed{display:none!important}main{padding-top:0!important}html{scroll-behavior:auto!important}";
const STYLE_ID = "live-preview";
const SETTLE_MS = 50;
const SETTLE_TRIES = 300;
const ANCHOR = 0.3;

const address = (state: State): string =>
    `/preview/draft/?url=${encodeURIComponent(`${location.origin}/__draft/${encodeURIComponent(state.name)}?t=${state.t}`)}`;

const prose = (frame: HTMLIFrameElement): HTMLElement | null =>
    frame.contentDocument?.querySelector<HTMLElement>("article .prose") ?? null;

function scroller(): Element | null {
    const page = view.contentDocument;
    return page ? (page.scrollingElement ?? page.documentElement) : null;
}

function hideChrome(): void {
    const page = view.contentDocument;
    if (!page?.head || page.getElementById(STYLE_ID))
        return;
    const style = page.createElement("style");
    style.id = STYLE_ID;
    style.textContent = CHROME;
    page.head.appendChild(style);
}

function rendered(frame: HTMLIFrameElement): Promise<HTMLElement> {
    return new Promise((done, fail) => {
        let before = "";
        let calm = 0;
        let tries = 0;
        const timer = setInterval(() => {
            const body = prose(frame);
            const now = body ? body.innerHTML : "";
            calm = now && now === before ? calm + 1 : 0;
            before = now;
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
let shown = "";
let wanted: Position | null = null;

function scrollTo(position: Position): void {
    wanted = position;
    const body = prose(view);
    const scroll = scroller();
    const frame = view.contentWindow;
    if (!body || !scroll || !frame || position.name !== shown)
        return;
    const base = scroll.scrollTop;
    const top = (element: Element): number => element.getBoundingClientRect().top + base;
    const headings = [...body.querySelectorAll("h1,h2,h3,h4,h5,h6")];
    const current = headings[position.index];
    if (position.index >= 0 && !current)
        return;
    const from = current ? top(current) : top(body);
    const following = headings[position.index + 1];
    const to = following ? top(following) : top(body) + body.offsetHeight;
    scroll.scrollTop = from + position.fraction * (to - from) - frame.innerHeight * ANCHOR;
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
        const body = prose(view);
        if (state.name !== shown || !body) {
            shown = state.name;
            view.src = address(state);
            await rendered(view).catch(() => undefined);
        }
        else {
            hidden.src = address(state);
            const next = await rendered(hidden);
            replaceHeader();
            const scroll = scroller();
            const kept = scroll?.scrollTop ?? 0;
            replaceChanged(body, next);
            if (scroll)
                scroll.scrollTop = kept;
        }
        if (wanted)
            scrollTo(wanted);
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

view.addEventListener("load", hideChrome);
setInterval(hideChrome, 300);

const events = new EventSource("/__events");
events.addEventListener("change", (event) => void update(JSON.parse((event as MessageEvent<string>).data) as State));
events.addEventListener("pos", (event) => scrollTo(JSON.parse((event as MessageEvent<string>).data) as Position));
