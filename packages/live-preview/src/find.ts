interface Segment {
    node: Text;
    start: number;
    end: number;
}

interface HighlightRegistryLike {
    set(name: string, highlight: unknown): void;
    delete(name: string): boolean;
}

interface WindowWithHighlights extends Window {
    CSS?: { highlights?: HighlightRegistryLike };
    Highlight?: new (...ranges: AbstractRange[]) => unknown;
}

const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"]);
const BLOCK = new Set([
    "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "DD", "DETAILS", "DIALOG", "DIV", "DL", "DT",
    "FIELDSET", "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6",
    "HEADER", "HR", "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION", "SUMMARY", "TABLE",
    "TBODY", "TD", "TFOOT", "TH", "THEAD", "TR", "UL",
]);
const HIGHLIGHT_ALL = "zk-find";
const HIGHLIGHT_CURRENT = "zk-find-current";
const SCROLL_MARGIN = 48;

export function findTextMatches(text: string, query: string, matchCase: boolean): Array<[number, number]> {
    if (!query)
        return [];
    const haystack = matchCase ? text : text.toLowerCase();
    const needle = matchCase ? query : query.toLowerCase();
    const matches: Array<[number, number]> = [];
    let from = 0;
    while (from <= haystack.length - needle.length) {
        const at = haystack.indexOf(needle, from);
        if (at < 0)
            break;
        matches.push([at, at + needle.length]);
        from = at + needle.length;
    }
    return matches;
}

function isHidden(element: Element): boolean {
    if (SKIP.has(element.tagName))
        return true;
    if (element instanceof HTMLElement && element.hidden)
        return true;
    const view = element.ownerDocument.defaultView;
    if (!view)
        return false;
    const style = view.getComputedStyle(element);
    return style.display === "none" || style.visibility === "hidden";
}

function rangeForSpan(doc: Document, segments: Segment[], start: number, end: number): Range | null {
    let startNode: Text | null = null;
    let startOffset = 0;
    let endNode: Text | null = null;
    let endOffset = 0;
    for (const seg of segments) {
        if (!startNode && start < seg.end) {
            startNode = seg.node;
            startOffset = Math.max(0, start - seg.start);
        }
        if (end <= seg.end) {
            endNode = seg.node;
            endOffset = Math.max(0, end - seg.start);
            break;
        }
    }
    if (!startNode || !endNode)
        return null;
    const range = doc.createRange();
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);
    return range;
}

export function collectRanges(root: Element, query: string, matchCase: boolean): Range[] {
    if (!query)
        return [];
    const doc = root.ownerDocument;
    const ranges: Range[] = [];
    let segments: Segment[] = [];
    let text = "";

    const flush = (): void => {
        if (segments.length === 0)
            return;
        for (const [start, end] of findTextMatches(text, query, matchCase)) {
            const range = rangeForSpan(doc, segments, start, end);
            if (range)
                ranges.push(range);
        }
        segments = [];
        text = "";
    };

    const walk = (node: Node): void => {
        if (node.nodeType === Node.TEXT_NODE) {
            const value = node.nodeValue ?? "";
            if (!value)
                return;
            const start = text.length;
            text += value;
            segments.push({ node: node as Text, start, end: text.length });
            return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE)
            return;
        const element = node as Element;
        if (isHidden(element))
            return;
        const isBlock = BLOCK.has(element.tagName);
        if (isBlock)
            flush();
        for (const child of Array.from(element.childNodes))
            walk(child);
        if (isBlock)
            flush();
    };

    walk(root);
    flush();
    return ranges;
}

export function clearHighlights(win: Window | null): void {
    const target = win as WindowWithHighlights | null;
    target?.CSS?.highlights?.delete(HIGHLIGHT_ALL);
    target?.CSS?.highlights?.delete(HIGHLIGHT_CURRENT);
}

export function applyHighlights(win: Window | null, ranges: Range[], activeIndex: number): void {
    if (!win)
        return;
    const target = win as WindowWithHighlights;
    const registry = target.CSS?.highlights;
    const HighlightCtor = target.Highlight;
    if (registry && HighlightCtor) {
        registry.delete(HIGHLIGHT_ALL);
        registry.delete(HIGHLIGHT_CURRENT);
        if (ranges.length === 0)
            return;
        registry.set(HIGHLIGHT_ALL, new HighlightCtor(...ranges));
        const active = ranges[activeIndex];
        if (active)
            registry.set(HIGHLIGHT_CURRENT, new HighlightCtor(active));
        return;
    }
    const selection = win.getSelection();
    if (!selection)
        return;
    selection.removeAllRanges();
    const active = ranges[activeIndex];
    if (active)
        selection.addRange(active.cloneRange());
}

export function scrollRangeIntoView(win: Window | null, range: Range): void {
    if (!win)
        return;
    const scroll = win.document.scrollingElement ?? win.document.documentElement;
    if (!scroll)
        return;
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0)
        return;
    if (rect.top >= SCROLL_MARGIN && rect.bottom <= win.innerHeight - SCROLL_MARGIN)
        return;
    const targetTop = scroll.scrollTop + rect.top - (win.innerHeight - rect.height) / 2;
    scroll.scrollTop = Math.max(0, targetTop);
}
