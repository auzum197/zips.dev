#!/usr/bin/env node
/* Checks that the reStructuredText converter of the preview page gives the
 * pages of the sync.
 *
 *   pnpm test:rst
 *
 * Every published reStructuredText document of vendor/zips goes through the
 * files of public/rst/ (`pnpm build:rst`; Pyodide runs here, in Node) and
 * the render module, and must equal content/rendered byte for byte. The
 * vendored clone must be at the commit of content/meta.json.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseHeader, renderDocument } from "../src/lib/render";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ZIPS_DIR = path.join(ROOT, "vendor", "zips", "zips");
const RST = path.join(ROOT, "public", "rst");
const build = fs.existsSync(RST) ? fs.readdirSync(RST).find((name) => fs.existsSync(path.join(RST, name, "worker.js"))) : undefined;
if (!build)
    throw new Error("rst-check: public/rst is not built; run `pnpm build:rst`");
if (!fs.existsSync(ZIPS_DIR))
    throw new Error("rst-check: no vendored zcash/zips at vendor/zips");
const dir = path.join(RST, build);

const { loadPyodide } = (await import(pathToFileURL(path.join(dir, "pyodide.mjs")).href)) as { loadPyodide(options: { indexURL: string }): Promise<unknown> };
const { createConverter } = (await import(pathToFileURL(path.join(dir, "convert.mjs")).href)) as typeof import("./rst/convert.mjs");
const convert = await createConverter({
    loadPyodide,
    indexURL: dir + path.sep,
    docutils: new Uint8Array(fs.readFileSync(path.join(dir, "docutils.zip"))),
    script: fs.readFileSync(path.join(dir, "rst2fragment.py"), "utf8"),
});

/* The same file list and the same link targets as scripts/sync.mts. */
const files = fs
    .readdirSync(ZIPS_DIR)
    .filter((f) => /\.(md|rst)$/i.test(f))
    .filter((f) => !/^zip-(template|guide)/i.test(f))
    .sort();
const routes = new Map<string, string>();
for (const filename of files) {
    const slug = filename.replace(/\.(md|rst)$/i, "");
    const zip = String(parseHeader(fs.readFileSync(path.join(ZIPS_DIR, filename), "utf8")).meta?.zip ?? "");
    routes.set(slug.toLowerCase(), /^\d+$/.test(zip) ? `/zip/${parseInt(zip, 10)}/` : `/drafts/${slug}/`);
}
const links = { routes, assets: new Set(fs.readdirSync(path.join(ROOT, "public", "upstream"))) };

const different: string[] = [];
let documents = 0;
for (const filename of files.filter((f) => /\.rst$/i.test(f))) {
    const slug = filename.replace(/\.rst$/i, "");
    const page = path.join(ROOT, "content", "rendered", `${slug}.html`);
    if (!fs.existsSync(page))
        continue;
    documents++;
    let html: string;
    try {
        html = (await renderDocument(fs.readFileSync(path.join(ZIPS_DIR, filename), "utf8"), { format: "rst", links, rst: convert })).html;
    }
    catch (e) {
        html = `(the conversion failed: ${String((e as Error).message).slice(-200)})`;
    }
    if (html !== fs.readFileSync(page, "utf8"))
        different.push(slug);
}
console.log(`rst-check: ${documents - different.length} of ${documents} documents equal to content/rendered`);
if (different.length || documents === 0) {
    console.error(`rst-check: different: ${different.join(" ") || "(no document)"}`);
    process.exit(1);
}
process.exit(0);
