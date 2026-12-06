/* A local file as a document page. Everything runs in the browser.
 *
 * The renderer (render.ts, with the math), the syntax highlighting
 * (highlight.ts) and the sanitizer are loaded by renderDraft, on the first
 * call: a page that imports this module does not get them in its bundle.
 * They are one chunk, "renderer" (see next.config.ts). A reStructuredText
 * file also needs the converter of rst.ts, which loads when the first such
 * file comes.
 */
import type { ZipMeta } from "./types";

export interface Draft {
    zip: ZipMeta;
    /** The text, safe to put in the page. */
    html: string;
}
/** LinkContext of src/lib/links.ts, in a form that a server component can
 *  give to a client component. */
export interface DraftLinks {
    routes: [string, string][];
    assets: string[];
}

export type DraftFormat = "md" | "rst";

/** The format of a file that the preview can show, from its name; null for
 *  another file. reStructuredText needs the converter that
 *  `scripts/build-rst.mts` builds: without it, such a file is refused. */
export function draftFormat(filename: string): DraftFormat | null {
    if (/\.md$/i.test(filename))
        return "md";
    if (/\.rst$/i.test(filename) && process.env.NEXT_PUBLIC_RST_WORKER)
        return "rst";
    return null;
}
export const isDraft = (filename: string): boolean => draftFormat(filename) !== null;
/** The media type of a draft file. */
export const draftType = (filename: string): string => (/\.rst$/i.test(filename) ? "text/x-rst" : "text/markdown");

/** Renders a Markdown or reStructuredText file and makes the HTML safe to put
 *  in the page.
 *
 *  A draft can contain raw HTML, and the file is not trusted. The sanitizer
 *  works on the final text, after the changes that the renderer makes to the
 *  HTML string. It removes scripts, frames, event handler attributes and
 *  script URLs, and also forms, which can send the reader to another page.
 *  It keeps the ids, which the table of contents links to (a heading
 *  "Implementation" has an id that `document` also has); `name` is the
 *  attribute that can replace a property of `document`. It keeps `form` on
 *  `<mo>`: the renderer makes it for a formula. */
export async function renderDraft(filename: string, source: string, links: DraftLinks): Promise<Draft> {
    const format = draftFormat(filename);
    if (format === null)
        throw new Error(`renderDraft: ${filename} is not a file that the preview can show`);
    const [{ renderDocument, documentFields }, { default: DOMPurify }, converter] = await Promise.all([
        import(/* webpackChunkName: "renderer" */ "./render"),
        import(/* webpackChunkName: "renderer" */ "dompurify"),
        format === "md"
            ? import(/* webpackChunkName: "renderer" */ "./highlight").then(({ shikiUsed }) => ({ highlight: shikiUsed }))
            : import(/* webpackChunkName: "renderer" */ "./rst").then(({ browserRst }) => ({ rst: browserRst })),
    ]);
    const doc = await renderDocument(source, {
        format,
        links: { routes: new Map(links.routes), assets: new Set(links.assets) },
        ...converter,
    });
    const html = DOMPurify.sanitize(doc.html, {
        SANITIZE_DOM: false,
        FORBID_ATTR: ["name"],
        FORBID_TAGS: ["form"],
        ADD_ATTR: (attribute, tag) => attribute === "form" && tag === "mo",
    });
    const slug = filename.replace(/\.[^.]+$/, "");
    const { number, ...fields } = documentFields(doc.meta, slug);
    return {
        html,
        zip: {
            slug,
            number,
            displayNumber: number === null ? "???" : String(number),
            kind: number === null ? "draft" : "zip",
            filename,
            format,
            ...fields,
            pullRequests: [],
            upstreamPath: "",
            upstreamUrl: "",
            headings: doc.headings,
            wordCount: doc.wordCount,
            rendered: true,
        },
    };
}
