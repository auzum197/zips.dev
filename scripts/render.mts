/* Render one ZIP document: source text in, page fragment and metadata out.
 *
 * This module has no file, network or process access, so a command line tool
 * or a browser page can use it. The caller supplies the text, the link
 * targets and, for reStructuredText, the converter (`render-docutils.mts`
 * is the one the sync uses).
 */
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkRehype from "remark-rehype";
import rehypeRaw from "rehype-raw";
import rehypeSlug from "rehype-slug";
import rehypeShiki from "@shikijs/rehype";
import rehypeStringify from "rehype-stringify";
import temml from "temml";
import { fromHtml } from "hast-util-from-html";
import { visit } from "unist-util-visit";
import type { ElementContent, Root as HastRoot } from "hast";
import type {
    Paragraph,
    PhrasingContent,
    Root as MdastRoot,
    RootContent as MdastContent,
} from "mdast";
import type { Transformer } from "unified";
import { rewriteLinks, type LinkContext } from "./links.mjs";

export type { LinkContext };

/** Metadata header values: a scalar or a repeated key collected into a list. */
export type MetaValue = string | string[];
export type Meta = Record<string, MetaValue>;

export interface Heading {
    level: number;
    id: string;
    text: string;
}

/** Converts a reStructuredText body to an HTML fragment. Each heading must
 *  carry the id of its section. Throws `RenderError` if the conversion fails. */
export type RstRenderer = (rst: string) => string | Promise<string>;

export interface RenderOptions {
    format: "md" | "rst";
    /** Where the relative links and images of the document go. */
    links: LinkContext;
    /** Required for `format: "rst"`. */
    rst?: RstRenderer;
}

export interface RenderedDocument {
    html: string;
    /** The h1-h4 headings that have an id, in document order. */
    headings: Heading[];
    wordCount: number;
    /** The fields of the metadata header, or null if the document has none. */
    meta: Meta | null;
}

export class RenderError extends Error {
    override name = "RenderError";
}

export async function renderDocument(source: string, options: RenderOptions): Promise<RenderedDocument> {
    const { meta, body } = parseHeader(source);
    let fragment: string;
    if (options.format === "md")
        fragment = await renderMd(body);
    else {
        if (!options.rst)
            throw new Error("renderDocument: reStructuredText needs the `rst` option");
        fragment = await options.rst(preprocessRstMath(body));
    }
    const html = injectHeadingAnchors(wrapMath(rewriteLinks(fragment, options.links)));
    return { html, headings: extractHeadings(html), wordCount: wordCount(html), meta };
}

function decodeEntities(s: string): string {
    return s
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&nbsp;/g, " ");
}
/** The text of an HTML fragment, on one line. */
export function stripTags(s: string): string {
    return decodeEntities(s.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
}
export function parseHeader(source: string): { meta: Meta | null; body: string } {
    const lines = source.replace(/\r\n/g, "\n").split("\n");
    let i = 0;
    while (i < lines.length && lines[i].trim() === "")
        i++;
    /* zcash/zips indents the metadata header (2-space in .rst, 4-space in
     * .md, wrapped in a leading `::` literal block). Some third-party repos
     * (e.g. tachyon-zcash/zips) wrap it in a fenced code block at zero
     * indent instead. Parse that variant the same way; the body then starts
     * after the closing fence. A document that does not open with a fence,
     * or whose fence does not begin with a key, parses exactly as before. */
    const fence = lines[i]?.match(/^(```+|~~~+)\s*$/);
    let inFence = false;
    if (fence) {
        i++;
        inFence = true;
    }
    else {
        if (lines[i] !== undefined && lines[i].trim() === "::")
            i++;
        while (i < lines.length && lines[i].trim() === "")
            i++;
    }
    const keyRe = inFence
        ? /^(\s*)([A-Za-z][A-Za-z0-9-]*):(?:\s(.*))?$/
        : /^(\s+)([A-Za-z][A-Za-z0-9-]*):(?:\s(.*))?$/;
    const first = lines[i]?.match(keyRe);
    if (!first)
        return { meta: null, body: source };
    const baseIndent = first[1].length;
    const scalars: Record<string, string> = {};
    const lists: Record<string, string[]> = {};
    const multi: Record<string, string[]> = {};
    while (i < lines.length) {
        const line = lines[i];
        if (line.trim() === "") {
            const next = lines[i + 1] ?? "";
            const m = next.match(/^(\s+)\S/);
            if (!m || m[1].length <= baseIndent)
                break;
            i++;
            continue;
        }
        if (line.trim() !== "" && line.length - line.trimStart().length < baseIndent)
            break;
        const m = line.match(keyRe);
        if (m && m[1].length === baseIndent) {
            const key = m[2].toLowerCase().replace(/-/g, "_");
            const val = (m[3] ?? "").trim();
            if (val === "")
                multi[key] = [];
            else if (key in multi)
                multi[key].push(val);
            else {
                scalars[key] = val;
                if (!Object.prototype.hasOwnProperty.call(scalars, key))
                    lists[key] = [val];
            }
        }
        else if (/^\s+\S/.test(line)) {
            const keys = Object.keys(multi);
            const last = keys[keys.length - 1];
            if (last)
                multi[last].push(line.trim());
        }
        else
            break;
        i++;
    }
    let body = lines.slice(i).join("\n").replace(/^\s*\n+/, "");
    if (inFence && /^(```+|~~~+)\s*$/.test(lines[i] ?? ""))
        body = lines.slice(i + 1).join("\n").replace(/^\s*\n+/, "");
    const meta: Meta = { ...scalars };
    for (const [k, v] of Object.entries(multi)) {
        meta[k] = v.length === 1 ? v[0] : v;
    }
    return { meta, body };
}
/** The headings of a page fragment that `renderDocument` made. */
export function extractHeadings(html: string): Heading[] {
    const out: Heading[] = [];
    const clean = html.replace(/<a class="hanchor"[\s\S]*?<\/a>/g, "");
    const re = /<h([1-4])((?:[^>"]|"[^"]*")*)\bid="([^"]+)"([^>]*)>([\s\S]*?)<\/h\1>/g;
    let m;
    while ((m = re.exec(clean))) {
        out.push({ level: Number(m[1]), id: m[3], text: stripTags(m[5]) });
    }
    return out;
}
const MATHISH = /^[a-z0-9]$|^[a-z0-9]\s*[-+*/=<>]\s*[a-z0-9]$/i;
function wrapMath(html: string): string {
    const parts = html.split(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>)/gi);
    return parts
        .map((part, i) => {
        if (i % 2 === 1)
            return part;
        return part.replace(/\$([^$\n]{1,120}?)\$/g, (full, inner) => {
            if (!/[\^_\\{}]/.test(inner) && !MATHISH.test(inner))
                return full;
            return `<code class="math-src">$${inner}$</code>`;
        });
    })
        .join("");
}
function injectHeadingAnchors(html: string): string {
    return html.replace(/<h([1-4])((?:[^>"]|"[^"]*")*\bid="([^"]+)"(?:[^>"]|"[^"]*")*)>/g, (full, level, attrs, id) => `<h${level}${attrs}><a class="hanchor" href="#${id}" aria-hidden="true" tabindex="-1">#</a>`);
}
export function wordCount(html: string): number {
    const text = stripTags(html);
    return text ? text.split(/\s+/).length : 0;
}
function mathToHast(node: { type: string; value?: unknown }): ElementContent {
    const tex = String(node.value ?? "");
    try {
        return fromHtml(temml.renderToString(tex, { displayMode: node.type === "math" }), {
            fragment: true,
        }).children[0] as ElementContent;
    }
    catch {
        return {
            type: "element",
            tagName: "code",
            properties: { className: ["math-src"] },
            children: [{ type: "text", value: `$${tex}$` }],
        };
    }
}
function rehypeHeadingAnchorLabels(): Transformer<HastRoot> {
    return (tree) => {
        visit(tree, "element", (node) => {
            if (!/^h[1-6]$/.test(node.tagName))
                return;
            const last = node.children[node.children.length - 1];
            if (!last || last.type !== "text")
                return;
            const m = last.value.match(/\s*\[([a-z0-9][a-z0-9-]*)\]\s*$/);
            if (!m)
                return;
            last.value = last.value.slice(0, m.index).trimEnd();
            node.properties.id = m[1];
        });
    };
}
function splitTightDeflist(node: Paragraph): [MdastContent, MdastContent] | null {
    for (let ci = 0; ci < node.children.length; ci++) {
        const child = node.children[ci];
        if (child.type !== "text")
            continue;
        const m = child.value.match(/\n(?=:\s+\S)/);
        if (!m)
            continue;
        const before = child.value.slice(0, m.index);
        const after = child.value.slice((m.index ?? 0) + 1).replace(/^:\s+/, "");
        if (ci === 0 && !before.trim())
            continue;
        const termChildren: PhrasingContent[] = [
            ...node.children.slice(0, ci),
            { type: "text", value: before.replace(/\n$/, "") },
        ];
        const descChildren: PhrasingContent[] = [
            { type: "text", value: after },
            ...node.children.slice(ci + 1),
        ];
        const term: MdastContent = {
            type: "definitionTerm",
            children: termChildren.filter((c) => c.type !== "text" || c.value !== ""),
        };
        const desc: MdastContent = {
            type: "definitionDescription",
            children: descChildren,
        };
        return [term, desc];
    }
    return null;
}
function remarkZipDeflists(): Transformer<MdastRoot> {
    return (tree) => {
        const out: MdastContent[] = [];
        for (const node of tree.children) {
            const first = node.type === "paragraph" ? node.children[0] : null;
            if (first?.type === "text" &&
                /^:\s+\S/.test(first.value) &&
                out.length > 0 &&
                out[out.length - 1].type === "paragraph") {
                first.value = first.value.replace(/^:\s+/, "");
                // Reaching here implies `node` is the paragraph that owns `first`.
                out.push({ type: "definitionTerm", children: (out.pop() as Paragraph).children }, { type: "definitionDescription", children: (node as Paragraph).children });
                continue;
            }
            if (node.type === "paragraph") {
                const pair = splitTightDeflist(node);
                if (pair) {
                    out.push(...pair);
                    continue;
                }
            }
            out.push(node);
        }
        const wrapped: MdastContent[] = [];
        for (const node of out) {
            const isDef = node.type === "definitionTerm" || node.type === "definitionDescription";
            const last = wrapped[wrapped.length - 1];
            if (isDef && last?.type === "definitionList")
                last.children.push(node);
            else if (isDef)
                wrapped.push({ type: "definitionList", children: [node] });
            else
                wrapped.push(node);
        }
        tree.children = wrapped;
    };
}
const mdProcessor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkZipDeflists)
    .use(remarkMath)
    .use(remarkRehype, {
    allowDangerousHtml: true,
    handlers: {
        math: (_state, node) => mathToHast(node),
        inlineMath: (_state, node) => mathToHast(node),
        definitionList: (state, node) => ({
            type: "element",
            tagName: "dl",
            properties: {},
            children: state.all(node),
        }),
        definitionTerm: (state, node) => ({
            type: "element",
            tagName: "dt",
            properties: {},
            children: state.all(node),
        }),
        definitionDescription: (state, node) => ({
            type: "element",
            tagName: "dd",
            properties: {},
            children: state.all(node),
        }),
    },
})
    .use(rehypeRaw)
    .use(rehypeHeadingAnchorLabels)
    .use(rehypeSlug)
    .use(rehypeShiki, {
    themes: { light: "github-light-high-contrast", dark: "github-dark-high-contrast" },
    defaultColor: false,
})
    .use(rehypeStringify);
async function renderMd(body: string): Promise<string> {
    const file = await mdProcessor.process(normalizeMathFences(body));
    return String(file);
}
function normalizeMathFences(md: string): string {
    const lines = md.split("\n");
    const out: string[] = [];
    let inCode = false;
    let inMath = false;
    for (const line of lines) {
        if (/^\s*(```|~~~)/.test(line)) {
            inCode = !inCode;
            out.push(line);
            continue;
        }
        if (inCode) {
            out.push(line);
            continue;
        }
        if (inMath) {
            const m = line.match(/^(.*?)\$\$\s*$/);
            if (m) {
                if (m[1].length)
                    out.push(m[1]);
                out.push("$$");
                inMath = false;
            }
            else {
                out.push(line);
            }
            continue;
        }
        if (/^\$\$/.test(line)) {
            if (!/\$\$\s*$/.test(line.slice(2)))
                inMath = true;
            out.push(line);
            continue;
        }
        out.push(line);
    }
    return out.join("\n");
}
function preprocessRstMath(body: string): string {
    return body.replace(/\$([^$\n]{1,120}?)\$/g, (full, inner) => {
        if (!/[\^_\\{}]/.test(inner) && !MATHISH.test(inner))
            return full;
        return ":math:`" + inner + "`";
    });
}
