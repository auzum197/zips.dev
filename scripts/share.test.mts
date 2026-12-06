import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_SHARE_BYTES, ShareError, pickFile, shareLink, ticketFromHash } from "../src/lib/share";

const ticket = "blob" + "abc234".repeat(20);

test("the ticket is read from the fragment", () => {
    assert.equal(ticketFromHash(`#${ticket}`), ticket);
    assert.equal(ticketFromHash(`#${ticket.toUpperCase()}`), ticket);
    assert.equal(ticketFromHash(ticket), ticket);
});

test("the id of a heading is not a ticket", () => {
    assert.equal(ticketFromHash(""), null);
    assert.equal(ticketFromHash("#abstract"), null);
    assert.equal(ticketFromHash("#blob"), null);
    assert.equal(ticketFromHash(`#${ticket}-and-more`), null);
});

test("the link is the shared page with the ticket in the fragment", () => {
    assert.equal(shareLink("https://zipreader.org/preview/draft/?d=0a1b2c3d", ticket), `https://zipreader.org/shared/#${ticket}`);
    assert.equal(shareLink("https://zipreader.org/es/preview/files/", ticket), `https://zipreader.org/es/shared/#${ticket}`);
    assert.equal(shareLink("https://zipreader.org/preview/#abstract", ticket), `https://zipreader.org/shared/#${ticket}`);
    assert.equal(ticketFromHash(new URL(shareLink("http://localhost:3000/preview/draft/?d=0a1b2c3d", ticket)).hash), ticket);
});

const kind = (fn: () => unknown) => {
    try {
        fn();
    }
    catch (e) {
        return e instanceof ShareError ? e.kind : e;
    }
    return null;
};

test("the first Markdown file of a share is the document", () => {
    const md = { name: "draft.md", size: 10, hash: "b" };
    assert.equal(pickFile({ files: [{ name: "figure.png", size: 5, hash: "a" }, md], totalSize: 15 }), md);
});

test("a share with no Markdown file is refused before the download", () => {
    assert.equal(kind(() => pickFile({ files: [{ name: "notes.txt", size: 1, hash: "a" }], totalSize: 1 })), "unsupported");
    assert.equal(kind(() => pickFile({ files: [], totalSize: 0 })), "unsupported");
});

test("a share above the size limit is refused before the download", () => {
    const size = MAX_SHARE_BYTES + 1;
    assert.equal(kind(() => pickFile({ files: [{ name: "draft.md", size, hash: "a" }], totalSize: size })), "transfer");
});
