import assert from "node:assert/strict";
import { test } from "node:test";
import { bodyHash, entryFiles, isOpenPull, matchUpstream, noDocumentLeft, type UpstreamDoc } from "./watched.mjs";

const origins = ["valargroup/zips"];
const bonsai = { filename: "zips/draft-valargroup-bonsai.md", status: "added", sha: "aaa", bodySha: "body-aaa", title: "Bonsai: A Signature Scheme" };
const pull = (over: Partial<UpstreamDoc> = {}): UpstreamDoc => ({ where: "zcash/zips#1600", slug: "draft-valargroup-bonsai", sha: "bbb", bodySha: "body-bbb", title: "Another title", headRepo: "someone/zips", ...over });

test("only open pull requests are kept", () => {
    assert.equal(isOpenPull({ state: "open" }), true);
    assert.equal(isOpenPull({ state: "closed" }), false);
    assert.equal(isOpenPull({}), false);
});

test("bodyHash normalizes line endings and ignores empty bodies", () => {
    assert.equal(bodyHash("\nHello\r\nworld\r\n"), bodyHash("Hello\nworld"));
    assert.equal(bodyHash("   \n\r\n  "), undefined);
});

test("the same blob is the same document, also under a different name", () => {
    assert.deepEqual(matchUpstream(bonsai, origins, [pull({ slug: "zip-0999", sha: "aaa" })]), { same: true, by: "zcash/zips#1600", reason: "same content" });
});

test("the same body is the same document, also under a different name and header", () => {
    assert.deepEqual(matchUpstream(bonsai, origins, [pull({ slug: "zip-0274", sha: "ccc", bodySha: "body-aaa" })]), { same: true, by: "zcash/zips#1600", reason: "same body" });
});

test("the same name in a pull request from the same repository is the same document", () => {
    assert.deepEqual(matchUpstream(bonsai, origins, [pull({ headRepo: "valargroup/zips" })]), { same: true, by: "zcash/zips#1600", reason: "same repository" });
});

test("the same title is the same document, also under a different name", () => {
    assert.deepEqual(matchUpstream(bonsai, origins, [pull({ where: "zcash/zips", slug: "zip-0274", headRepo: undefined, title: "bonsai:  a signature scheme" })]), { same: true, by: "zcash/zips", reason: "same title" });
});

test("placeholder titles do not match", () => {
    assert.equal(matchUpstream({ ...bonsai, bodySha: undefined, title: "TBD" }, origins, [pull({ slug: "zip-0999", title: "tbd" })]), null);
});

test("the same name alone is not the same document", () => {
    assert.deepEqual(matchUpstream(bonsai, origins, [pull()]), { same: false, by: "zcash/zips#1600" });
    assert.deepEqual(matchUpstream({ ...bonsai, sha: undefined, bodySha: undefined, title: undefined }, origins, [pull({ sha: undefined, bodySha: undefined, title: undefined })]), { same: false, by: "zcash/zips#1600" });
});

test("a document that zcash/zips does not have has no match", () => {
    assert.equal(matchUpstream(bonsai, origins, [pull({ slug: "draft-other" })]), null);
});

test("a change to an existing ZIP is a proposal: no match", () => {
    assert.equal(matchUpstream({ filename: "zips/zip-0200.rst", status: "modified", sha: "aaa" }, origins, [pull({ slug: "zip-0200", sha: "aaa" })]), null);
});

test("a file that is not a document has no match", () => {
    assert.equal(matchUpstream({ filename: "README.rst", status: "added", sha: "aaa" }, origins, [pull({ sha: "aaa" })]), null);
});

test("a pull request with a document left keeps its page", () => {
    assert.equal(noDocumentLeft([{ filename: ".github/workflows/render.yml", status: "modified" }]), true);
    assert.equal(noDocumentLeft([{ filename: "zips/draft-other.md", status: "added" }]), false);
});

test("an entry with files shows those files only", () => {
    const files = [{ filename: ".github/workflows/render.yml" }, { filename: "zips/draft-signature.md" }, { filename: "zips/draft-wallet.md" }];
    assert.deepEqual(entryFiles(files, ["zips/draft-wallet.md"]), [{ filename: "zips/draft-wallet.md" }]);
    assert.deepEqual(entryFiles(files), files);
    assert.deepEqual(entryFiles(files, ["zips/draft-other.md"]), []);
});
