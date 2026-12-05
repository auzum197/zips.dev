/* Tests for the document render module.
 *
 *   pnpm test
 *
 * The reStructuredText converter is a stand-in, so the tests need no Python.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { RenderError, parseHeader, renderDocument, type LinkContext } from "./render.mjs";

const links: LinkContext = { routes: new Map([["zip-0200", "/zip/200/"]]), assets: new Set() };

test("a Markdown document gives the fragment, the headings and the header fields", async () => {
    const doc = await renderDocument(
        "    ZIP: 1\n    Title: A title\n    Owners:\n        A <a@x>\n        B <b@x>\n\n# Abstract\n\nSee [ZIP 200](zip-0200.rst).\n",
        { format: "md", links },
    );
    assert.deepEqual(doc.meta, { zip: "1", title: "A title", owners: ["A <a@x>", "B <b@x>"] });
    assert.deepEqual(doc.headings, [{ level: 1, id: "abstract", text: "Abstract" }]);
    assert.equal(doc.wordCount, 4);
    assert.equal(
        doc.html,
        '<h1 id="abstract"><a class="hanchor" href="#abstract" aria-hidden="true" tabindex="-1">#</a>Abstract</h1>\n<p>See <a href="/zip/200/">ZIP 200</a>.</p>',
    );
});

test("Markdown definition lists, heading labels and formulas are rendered", async () => {
    const doc = await renderDocument("# Key derivation [keys]\n\nTerm\n:   The meaning of $x^2$.\n", { format: "md", links });
    assert.deepEqual(doc.headings, [{ level: 1, id: "keys", text: "Key derivation" }]);
    assert.match(doc.html, /<dl>\s*<dt>Term<\/dt>\s*<dd>The meaning of <math/);
});

test("a reStructuredText document goes through the given converter", async () => {
    let seen = "";
    const doc = await renderDocument("::\n\n  ZIP: 2\n  Title: T\n\nBody with $x_1$ and `ZIP 200 <zip-0200>`_.\n", {
        format: "rst",
        links,
        rst: (rst) => {
            seen = rst;
            return '<h1 id="terms">Terms</h1>\n<p><a class="reference external" href="zip-0200">ZIP 200</a></p>';
        },
    });
    assert.equal(seen, "Body with :math:`x_1` and `ZIP 200 <zip-0200>`_.\n");
    assert.deepEqual(doc.meta, { zip: "2", title: "T" });
    assert.deepEqual(doc.headings, [{ level: 1, id: "terms", text: "Terms" }]);
    assert.match(doc.html, /href="\/zip\/200\/"/);
});

test("a failed conversion is a RenderError", async () => {
    const rst = (): string => {
        throw new RenderError("bad input");
    };
    await assert.rejects(renderDocument("text\n", { format: "rst", links, rst }), RenderError);
    await assert.rejects(renderDocument("text\n", { format: "rst", links }), /needs the `rst` option/);
});

test("a header in a fenced block is parsed, and a document without a header has none", () => {
    assert.deepEqual(parseHeader("```\nZIP: 9\nTitle: Fenced\n```\n\nBody\n"), { meta: { zip: "9", title: "Fenced" }, body: "Body\n" });
    assert.deepEqual(parseHeader("# Just text\n"), { meta: null, body: "# Just text\n" });
});
