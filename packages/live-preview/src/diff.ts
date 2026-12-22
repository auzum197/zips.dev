export type Layout = "unified" | "split";

export interface Summary {
    added: number;
    removed: number;
    changed: number;
}

interface Part {
    text: string;
    word: boolean;
    changed: boolean;
}

interface Token {
    text: string;
    mark: () => void;
}

interface Row {
    old?: Element;
    next?: Element;
    kind: "same" | "added" | "removed" | "changed";
}

const ATOMIC = "math, .katex, svg, img";
const NOTE = "sup, a[data-footnote-ref]";
const PAIR_RATIO = 0.35;
const MAX_CELLS = 4_000_000;

function common(a: string[], b: string[]): [boolean[], boolean[]] {
    const keepA = new Array<boolean>(a.length).fill(false);
    const keepB = new Array<boolean>(b.length).fill(false);
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) {
        keepA[start] = keepB[start] = true;
        start++;
    }
    let endA = a.length - 1;
    let endB = b.length - 1;
    while (endA >= start && endB >= start && a[endA] === b[endB]) {
        keepA[endA--] = keepB[endB--] = true;
    }
    const n = endA - start + 1;
    const m = endB - start + 1;
    if (n <= 0 || m <= 0 || n * m > MAX_CELLS)
        return [keepA, keepB];
    const width = m + 1;
    const table = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--)
        for (let j = m - 1; j >= 0; j--)
            table[i * width + j] = a[start + i] === b[start + j]
                ? table[(i + 1) * width + j + 1] + 1
                : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
        if (a[start + i] === b[start + j]) {
            keepA[start + i] = keepB[start + j] = true;
            i++;
            j++;
        }
        else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
            i++;
        }
        else {
            j++;
        }
    }
    return [keepA, keepB];
}

function key(block: Element): string {
    const copy = block.cloneNode(true) as Element;
    for (const note of copy.querySelectorAll(NOTE))
        note.remove();
    return `${block.tagName}:${(copy.textContent ?? "").replace(/\s+/g, " ").trim()}`;
}

function tokens(root: Element, mark: string): { list: Token[]; apply: () => void } {
    const list: Token[] = [];
    const texts: { node: Text; parts: Part[] }[] = [];
    const walk = (node: Node): void => {
        if (node.nodeType === Node.TEXT_NODE) {
            const parts = (node.nodeValue ?? "").split(/(\s+)/).filter((text) => text !== "")
                .map((text): Part => ({ text, word: !/^\s+$/.test(text), changed: false }));
            texts.push({ node: node as Text, parts });
            for (const part of parts)
                if (part.word)
                    list.push({ text: part.text, mark: () => { part.changed = true; } });
            return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE)
            return;
        const element = node as Element;
        if (element.matches(ATOMIC)) {
            list.push({ text: `\u0000${element.textContent ?? ""}`, mark: () => element.classList.add(mark) });
            return;
        }
        for (const child of [...element.childNodes])
            walk(child);
    };
    walk(root);
    const apply = (): void => {
        for (const { node, parts } of texts) {
            if (!parts.some((part) => part.changed))
                continue;
            parts.forEach((part, i) => {
                if (!part.word && parts[i - 1]?.changed && parts[i + 1]?.changed)
                    part.changed = true;
            });
            const page = node.ownerDocument;
            const fragment = page.createDocumentFragment();
            let run: HTMLSpanElement | null = null;
            for (const part of parts) {
                if (!part.changed) {
                    run = null;
                    fragment.append(part.text);
                    continue;
                }
                if (!run) {
                    run = page.createElement("span");
                    run.className = mark;
                    fragment.append(run);
                }
                run.append(part.text);
            }
            node.replaceWith(fragment);
        }
    };
    return { list, apply };
}

function compare(old: Element, next: Element): { ratio: number; apply: () => void } {
    const a = tokens(old, "zk-del");
    const b = tokens(next, "zk-ins");
    const [keepA, keepB] = common(a.list.map((token) => token.text), b.list.map((token) => token.text));
    const shared = keepA.filter(Boolean).length;
    const total = a.list.length + b.list.length;
    return {
        ratio: total === 0 ? 1 : (2 * shared) / total,
        apply: () => {
            a.list.forEach((token, i) => { if (!keepA[i]) token.mark(); });
            b.list.forEach((token, i) => { if (!keepB[i]) token.mark(); });
            a.apply();
            b.apply();
        },
    };
}

function asOld(block: Element): Element {
    const copy = block.cloneNode(true) as Element;
    copy.classList.add("zk-old");
    copy.removeAttribute("id");
    for (const named of copy.querySelectorAll("[id]"))
        named.removeAttribute("id");
    return copy;
}

function rows(old: Element, next: Element): Row[] {
    const a = [...old.children];
    const b = [...next.children];
    const [keepA, keepB] = common(a.map(key), b.map(key));
    const out: Row[] = [];
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
        if (i < a.length && j < b.length && keepA[i] && keepB[j]) {
            out.push({ kind: "same", old: a[i++], next: b[j++] });
            continue;
        }
        const removed: Element[] = [];
        const added: Element[] = [];
        while (i < a.length && !keepA[i])
            removed.push(a[i++]);
        while (j < b.length && !keepB[j])
            added.push(b[j++]);
        const pairs = Math.min(removed.length, added.length);
        for (let k = 0; k < pairs; k++) {
            const left = asOld(removed[k]);
            const right = added[k].cloneNode(true) as Element;
            const result = left.tagName === right.tagName ? compare(left, right) : null;
            if (result && result.ratio >= PAIR_RATIO) {
                result.apply();
                out.push({ kind: "changed", old: left, next: right });
            }
            else {
                out.push({ kind: "removed", old: removed[k] }, { kind: "added", next: added[k] });
            }
        }
        for (const block of removed.slice(pairs))
            out.push({ kind: "removed", old: block });
        for (const block of added.slice(pairs))
            out.push({ kind: "added", next: block });
    }
    return out;
}

function tinted(block: Element, tint: string): Element {
    block.classList.add(tint);
    return block;
}

export function renderDiff(old: Element, next: Element, layout: Layout): { body: HTMLElement; summary: Summary } {
    const page = next.ownerDocument;
    const body = page.createElement("div");
    const summary: Summary = { added: 0, removed: 0, changed: 0 };
    const cell = (block: Element | null): HTMLElement => {
        const box = page.createElement("div");
        box.className = block ? "zk-cell" : "zk-cell zk-empty";
        if (block)
            box.append(block);
        return box;
    };
    for (const row of rows(old, next)) {
        const left = row.old
            ? row.kind === "changed" ? row.old : asOld(row.old)
            : null;
        const right = row.next
            ? row.kind === "changed" ? row.next : (row.next.cloneNode(true) as Element)
            : null;
        if (row.kind === "added")
            summary.added++;
        else if (row.kind === "removed")
            summary.removed++;
        else if (row.kind === "changed")
            summary.changed++;
        if (row.kind !== "same") {
            if (left)
                tinted(left, "zk-del-block");
            if (right)
                tinted(right, "zk-ins-block");
        }
        if (layout === "unified") {
            if (row.kind === "same" && right)
                body.append(right);
            else
                body.append(...[left, right].filter((block): block is Element => block !== null));
            continue;
        }
        const line = page.createElement("div");
        line.className = `zk-row zk-${row.kind}`;
        line.append(cell(left), cell(right));
        body.append(line);
    }
    return { body, summary };
}
