/* Tests for the files that the preview page takes.
 *
 *   pnpm test
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { draftFormat, draftType, isDraft } from "../src/lib/draft";
import { LinkError, linkSource } from "../src/lib/link";
import { ShareError, pickFile } from "../src/lib/share";

const built = (): void => {
    process.env.NEXT_PUBLIC_RST_WORKER = "/rst/x/worker.js";
};
afterEach(() => {
    delete process.env.NEXT_PUBLIC_RST_WORKER;
});

test("a Markdown file is a draft", () => {
    assert.equal(draftFormat("draft-x.md"), "md");
    assert.equal(draftFormat("DRAFT.MD"), "md");
    assert.equal(draftType("draft-x.md"), "text/markdown");
});

test("a reStructuredText file is a draft when the converter is built", () => {
    assert.equal(draftFormat("zip-0032.rst"), null);
    assert.equal(isDraft("zip-0032.rst"), false);
    built();
    assert.equal(draftFormat("zip-0032.rst"), "rst");
    assert.equal(draftFormat("ZIP-0032.RST"), "rst");
    assert.equal(draftType("zip-0032.rst"), "text/x-rst");
});

test("another file is not a draft", () => {
    built();
    for (const name of ["notes.txt", "page.html", "rst", "a.rst.pdf", ""])
        assert.equal(draftFormat(name), null, name);
});

test("a link to a reStructuredText file is taken when the converter is built", () => {
    const link = "https://github.com/zcash/zips/blob/main/zips/zip-0032.rst";
    assert.throws(() => linkSource(link), (e) => e instanceof LinkError && e.kind === "unsupported");
    built();
    assert.deepEqual(linkSource(link), { given: link, url: "https://raw.githubusercontent.com/zcash/zips/main/zips/zip-0032.rst", name: "zip-0032.rst" });
});

test("a shared reStructuredText file is taken when the converter is built", () => {
    const listing = { files: [{ name: "zip-0032.rst", size: 10, hash: "h" }], totalSize: 10 };
    assert.throws(() => pickFile(listing), (e) => e instanceof ShareError && e.kind === "unsupported");
    built();
    assert.equal(pickFile(listing).name, "zip-0032.rst");
});
