import assert from "node:assert/strict";
import { test } from "node:test";
import { LINK_PARAM, LinkError, MAX_LINK_BYTES, fetchLink, isLink, linkAddress, linkSource } from "../src/lib/link";
import { ticketFromHash } from "../src/lib/share";

const RAW = "https://raw.githubusercontent.com/zcash/zips/main/zips/zip-0231.md";

const kind = async (fn: () => unknown) => {
    try {
        await fn();
    }
    catch (e) {
        return e instanceof LinkError ? e.kind : e;
    }
    return null;
};

test("a raw URL is fetched as it is", () => {
    assert.deepEqual(linkSource(RAW), { given: RAW, url: RAW, name: "zip-0231.md" });
    assert.equal(linkSource(` ${RAW}#abstract\n`).url, RAW);
    assert.equal(linkSource("https://example.com/a%20b.md?token=1").url, "https://example.com/a%20b.md?token=1");
    assert.equal(linkSource("https://example.com/a%20b.md").name, "a b.md");
});

test("a URL with no scheme gets https", () => {
    assert.equal(linkSource("raw.githubusercontent.com/zcash/zips/main/zips/zip-0231.md").url, RAW);
    assert.equal(linkSource("http://example.com/draft.md").url, "https://example.com/draft.md");
    assert.equal(linkSource("http://localhost:8000/draft.md").url, "http://localhost:8000/draft.md");
});

test("a GitHub file page becomes its raw URL", () => {
    const page = "https://github.com/zcash/zips/blob/main/zips/zip-0231.md";
    assert.deepEqual(linkSource(`${page}?plain=1#L10`), { given: `${page}?plain=1#L10`, url: RAW, name: "zip-0231.md" });
    assert.equal(linkSource("github.com/zcash/zips/blob/main/zips/zip-0231.md").url, RAW);
    assert.equal(linkSource("https://github.com/zcash/zips/raw/main/zips/zip-0231.md").url, RAW);
    assert.equal(linkSource("https://github.com/o/r/blob/feat/topic/docs/draft.md").url, "https://raw.githubusercontent.com/o/r/feat/topic/docs/draft.md");
    assert.equal(linkSource("https://github.com/o/r/blob/0a1b2c3/draft.MD").url, "https://raw.githubusercontent.com/o/r/0a1b2c3/draft.MD");
});

test("a text that is not a URL of a Markdown file is refused", async () => {
    for (const text of ["", "draft.md", "# Title\n\nhttps://example.com/draft.md", "https://example.com/draft.md and more", "https://github.com/zcash/zips/pull/1200", "https://example.com/zip-0231.rst", "https://example.com/", "ftp://example.com/draft.md", "javascript:alert(1)//.md", "https://user:pw@example.com/draft.md"])
        assert.equal(await kind(() => linkSource(text)), "unsupported", text);
});

test("only a text that is one URL is a link", () => {
    assert.equal(isLink(RAW), true);
    assert.equal(isLink("github.com/zcash/zips/pull/1200"), true);
    assert.equal(isLink("draft.md"), false);
    assert.equal(isLink("See https://example.com/draft.md"), false);
    assert.equal(isLink("    ZIP: 1\n    Title: A draft"), false);
});

test("the address has the URL in the query, and is not a share ticket", () => {
    const address = linkAddress("https://github.com/zcash/zips/blob/main/zips/zip-0231.md?plain=1#L10");
    assert.equal(address, "/preview/draft/?url=https://github.com/zcash/zips/blob/main/zips/zip-0231.md%3Fplain%3D1%23L10");
    const url = new URL(`https://zipreader.org${address}#abstract`);
    assert.equal(url.searchParams.get(LINK_PARAM), "https://github.com/zcash/zips/blob/main/zips/zip-0231.md?plain=1#L10");
    assert.equal(url.searchParams.get("d"), null);
    assert.equal(ticketFromHash(url.hash), null);
    assert.equal(new URL(`https://zipreader.org${linkAddress("https://example.com/a.md?x=1&d=2")}`).searchParams.get("d"), null);
});

const source = linkSource("https://example.com/draft.md");
const serve = (response: () => Response | Promise<Response>, noCors: () => Response | Promise<Response> = response) => {
    globalThis.fetch = (async (_url: string, init?: RequestInit) => (init?.mode === "no-cors" ? noCors() : response())) as typeof fetch;
};
const refuse = () => Promise.reject(new TypeError("Failed to fetch"));

test("the file is read", async () => {
    serve(() => new Response("# A draft", { headers: { "content-type": "text/plain; charset=utf-8" } }));
    const file = await fetchLink(source);
    assert.equal(file.name, "draft.md");
    assert.equal(await file.text(), "# A draft");
});

test("each failure has its kind", async () => {
    serve(() => new Response("404: Not Found", { status: 404 }));
    assert.equal(await kind(() => fetchLink(source)), "notFound");
    serve(() => new Response("<!doctype html>", { headers: { "content-type": "text/html; charset=utf-8" } }));
    assert.equal(await kind(() => fetchLink(source)), "unsupported");
    serve(refuse, () => new Response(null));
    assert.equal(await kind(() => fetchLink(source)), "blocked");
    serve(refuse);
    assert.equal(await kind(() => fetchLink(source)), "offline");
});

test("a file above the size limit is refused, with or without the header", async () => {
    serve(() => new Response("x", { headers: { "content-length": String(MAX_LINK_BYTES + 1) } }));
    assert.equal(await kind(() => fetchLink(source)), "tooLarge");
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    serve(() => new Response(new ReadableStream({
        pull(controller) {
            sent++;
            controller.enqueue(chunk);
        },
    })));
    assert.equal(await kind(() => fetchLink(source)), "tooLarge");
    assert.ok(sent <= 4, `the download stops at the limit (${sent} MB sent)`);
});
