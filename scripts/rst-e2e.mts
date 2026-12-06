/* The preview page with a reStructuredText file, in a real browser.
 *
 *   pnpm build:rst && pnpm exec next build && pnpm start
 *   pnpm exec tsx scripts/rst-e2e.mts http://localhost:3000
 *
 * Checks that a Markdown file loads nothing of the converter, that a
 * reStructuredText file becomes a document page with the converter from the
 * site's own files, that the page is safe, and that a published ZIP (if
 * vendor/zips is there) gets the headings that the sync gave it.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit, type Page } from "playwright-core";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const step = (text: string) => console.log(`- ${text}`);

const MARKDOWN = `    ZIP: Unassigned
    Title: A Markdown draft
    Status: Draft

# Abstract

Text.
`;
const DRAFT = `::

  ZIP: Unassigned
  Title: A reStructuredText draft
  Owners: Ada <ada@example.com>
  Status: Draft
  Category: Consensus
  Created: 2026-12-06
  License: MIT

Abstract
========

Text with :math:\`x^2\`, a note [#note]_ and \`ZIP 200 <zip-0200.rst>\`_.

.. raw:: html

   <script>window.pwned = 1</script><img src="data:," onerror="window.pwned = 1">
   <form action="https://example.com/"><input name="q"></form>

Specification
=============

Details
-------

::

  a literal block

.. [#note] The text of the note.
`;
const file = (name: string, text: string) => ({ name, mimeType: "text/plain", buffer: Buffer.from(text) });

const engine = process.env.BROWSER === "webkit" ? webkit : process.env.BROWSER === "firefox" ? firefox : chromium;
const browser = await engine.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = false;
try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const converter: string[] = [];
    const elsewhere: string[] = [];
    page.on("pageerror", (e) => console.log("  [page error]", e.message));
    context.on("request", (r) => {
        if (new URL(r.url()).pathname.startsWith("/rst/"))
            converter.push(r.url());
        if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url()))
            elsewhere.push(r.url());
    });
    const open = async (name: string, text: string) => {
        await page.goto(`${base}/preview/`, { waitUntil: "networkidle" });
        await page.setInputFiles('input[type="file"]', file(name, text));
        await page.waitForURL(/\/preview\/draft\/\?d=[0-9a-f]{16}$/, { timeout: 120_000 });
        await page.locator("article .prose").waitFor({ timeout: 120_000 });
    };
    const view = (p: Page) => p.evaluate(() => ({
        title: document.querySelector("article h1")?.textContent,
        headings: [...document.querySelectorAll("article .prose :is(h1, h2, h3, h4)[id]")].map((h) => h.id),
        formulas: document.querySelectorAll("article .prose math").length,
        notes: document.querySelectorAll("article .prose aside.footnote").length,
        literal: document.querySelector("article .prose pre.literal-block")?.textContent,
        link: document.querySelector('article .prose a[href*="/zip/200/"]')?.textContent,
        unsafe: document.querySelectorAll("article script, article form, article [onerror]").length,
        pwned: (window as unknown as { pwned?: number }).pwned ?? null,
    }));

    step("a Markdown file loads nothing of the converter");
    await open("draft-markdown.md", MARKDOWN);
    assert.equal(converter.length, 0, converter.join(" "));

    step("a reStructuredText file becomes a document page");
    const started = Date.now();
    await open("draft-rst.rst", DRAFT);
    console.log(`  ${Date.now() - started} ms from the file to the page`);
    const seen = await view(page);
    assert.match(seen.title ?? "", /A reStructuredText draft/);
    assert.deepEqual(seen.headings, ["abstract", "specification", "details"]);
    assert.equal(seen.formulas, 1);
    assert.equal(seen.notes, 1);
    assert.equal(seen.literal?.trim(), "a literal block");
    assert.equal(seen.link, "ZIP 200");

    step("the converter comes from the site's own files");
    assert.ok(converter.some((u) => u.endsWith("/worker.js")) && converter.some((u) => u.endsWith("/pyodide.asm.wasm")), converter.join(" "));
    assert.equal(elsewhere.length, 0, elsewhere.join(" "));

    step("the raw HTML of the draft is made safe");
    assert.equal(seen.unsafe, 0);
    assert.equal(seen.pwned, null);

    step("a file that is not a draft is refused");
    await page.goto(`${base}/preview/`, { waitUntil: "networkidle" });
    await page.setInputFiles('input[type="file"]', file("notes.txt", "text"));
    await page.getByText("Not a Markdown or reStructuredText file.", { exact: true }).waitFor();

    const published = path.join(ROOT, "vendor", "zips", "zips", "zip-0032.rst");
    if (fs.existsSync(published)) {
        step("a published ZIP gets the headings of the sync");
        const { zips } = JSON.parse(fs.readFileSync(path.join(ROOT, "content", "zips.json"), "utf8")) as { zips: { slug: string; headings: { id: string }[] }[] };
        const again = Date.now();
        await open("zip-0032.rst", fs.readFileSync(published, "utf8"));
        console.log(`  ${Date.now() - again} ms from the file to the page, with the converter loaded`);
        const zip = await view(page);
        assert.deepEqual(zip.headings, zips.find((z) => z.slug === "zip-0032")?.headings.map((h) => h.id));
        assert.ok(zip.formulas > 300, `${zip.formulas} formulas`);
    }
    if (process.env.SHOTS)
        await page.screenshot({ path: path.join(process.env.SHOTS, "rst-draft.png"), fullPage: false });
    await context.close();
    console.log("ok");
}
catch (e) {
    failed = true;
    console.error(e);
}
finally {
    await browser.close();
}
process.exit(failed ? 1 : 0);
