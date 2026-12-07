/* Tests for the document render module.
 *
 *   pnpm test
 *
 * The reStructuredText converter is a stand-in, so the tests need no Python.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { shikiUsed } from "../src/lib/highlight";
import { RenderError, documentFields, parseHeader, renderDocument, type LinkContext } from "../src/lib/render";
import { shikiAll } from "./render-shiki.mjs";

const links: LinkContext = { routes: new Map([["zip-0200", "/zip/200/"]]), assets: new Set() };

test("a Markdown document gives the fragment, the headings and the header fields", async () => {
    const doc = await renderDocument(
        "    ZIP: 1\n    Title: A title\n    Owners:\n        A <a@x>\n        B <b@x>\n\n# Abstract\n\nSee [ZIP 200](zip-0200.rst).\n",
        { format: "md", links, highlight: shikiAll },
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
    const doc = await renderDocument("# Key derivation [keys]\n\nTerm\n:   The meaning of $x^2$.\n", { format: "md", links, highlight: shikiAll });
    assert.deepEqual(doc.headings, [{ level: 1, id: "keys", text: "Key derivation" }]);
    assert.match(doc.html, /<dl>\s*<dt>Term<\/dt>\s*<dd>The meaning of <math/);
});

test("punctuation after an inline formula moves into the formula", async () => {
    const doc = await renderDocument("let\n\n$a = b$.\n\nThen $x^2$, $y$ and $z$ are set.\n", { format: "md", links, highlight: shikiAll });
    assert.match(doc.html, /<p><math><mrow><mi>a<\/mi><mo>=<\/mo><mi>b<\/mi><mtext>\.<\/mtext><\/mrow><\/math><\/p>/);
    assert.match(doc.html, /<\/msup><mtext>,<\/mtext><\/math> <math><mi>y<\/mi><\/math> and <math><mi>z<\/mi><\/math> are set\./);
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

test("a Markdown document needs the highlighting", async () => {
    await assert.rejects(renderDocument("# A\n", { format: "md", links }), /`highlight` option/);
});

test("the highlighting for a browser gives the same HTML as the highlighting of the sync", async () => {
    const fence = (lang: string, code: string): string => "```" + lang + "\n" + code + "\n```\n\n";
    const source = "# Code\n\n" +
        fence("rust", "fn main() { let x: u32 = 1; }") +
        fence("js", "const a = `b${1}`;") +
        fence("html", "<p style=\"color: red\" onclick=\"a()\">x</p><script>let a = 1;</script>") +
        fence("python", "def f(x):\n    return x + 1") +
        fence("mermaid", "graph TD;\n    A-->B;") +
        fence("rst", ".. code-block:: python\n\n   x = 1") +
        "````markdown\n# T\n\n```c\nint x = 1;\n```\n````\n\n" +
        fence("text", "plain") +
        fence("no-such-language", "kept as it is") +
        fence("", "no language");
    const all = await renderDocument(source, { format: "md", links, highlight: shikiAll });
    const used = await renderDocument(source, { format: "md", links, highlight: shikiUsed });
    assert.match(all.html, /class="shiki shiki-themes github-light-high-contrast github-dark-high-contrast"/);
    assert.match(all.html, /<pre><code class="language-no-such-language">kept as it is/);
    assert.equal(used.html, all.html);
});

test("the header fields have the values that a page shows", () => {
    const { meta } = parseHeader("    ZIP: 32\n    Title: A title\n    Owners: A <a@x>\n    Status: [Revision 2] Draft\n    Created: 2024-01-02\n    Discussions-To: <https://x/1>\n\nBody\n");
    assert.deepEqual(documentFields(meta, "zip-0032"), {
        number: 32,
        title: "A title",
        abstract: "",
        status: "Draft",
        revision: 2,
        owners: ["A <a@x>"],
        credits: [],
        originalAuthors: [],
        category: "Unknown",
        created: "2024-01-02",
        license: "Unknown",
        discussionsTo: "https://x/1",
    });
    assert.equal(documentFields(null, "my-draft").title, "my-draft");
    assert.equal(documentFields(null, "my-draft").number, null);
});
