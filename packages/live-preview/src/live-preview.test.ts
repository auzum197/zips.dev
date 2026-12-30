import assert from "node:assert/strict";
import test from "node:test";
import { hasTextDiff, labelForDiffUri, normalizeEol } from "./diff-state";
import { findTextMatches } from "./find";

test("normalizeEol converts CRLF to LF", () => {
    assert.equal(normalizeEol("a\r\nb\r\nc"), "a\nb\nc");
});

test("hasTextDiff detects unchanged and modified files", () => {
    assert.equal(hasTextDiff("same\ntext", "same\ntext", true), false);
    assert.equal(hasTextDiff("same\r\ntext", "same\ntext", true), false);
    assert.equal(hasTextDiff("changed\ntext", "same\ntext", true), true);
});

test("hasTextDiff distinguishes tracked and untracked files without a base", () => {
    assert.equal(hasTextDiff("new draft", null, false), false);
    assert.equal(hasTextDiff("staged draft", null, true), true);
});

test("labelForDiffUri extracts git refs and file names", () => {
    assert.equal(labelForDiffUri({ scheme: "git", path: "/repo/zip.md", query: JSON.stringify({ ref: "" }) }, "HEAD"), "HEAD");
    assert.equal(labelForDiffUri({ scheme: "git", path: "/repo/zip.md", query: JSON.stringify({ ref: "~" }) }, "HEAD"), "index");
    assert.equal(labelForDiffUri({ scheme: "git", path: "/repo/zip.md", query: JSON.stringify({ ref: "0123456789abcdef0123456789abcdef01234567" }) }, "HEAD"), "0123456");
    assert.equal(labelForDiffUri({ scheme: "git", path: "/repo/zip.md", query: JSON.stringify({ ref: "main" }) }, "HEAD"), "main");
    assert.equal(labelForDiffUri({ scheme: "file", path: "/repo/zip-0200.md", query: "" }, "HEAD"), "zip-0200.md");
    assert.equal(labelForDiffUri({ scheme: "untitled", path: "Untitled-1", query: "" }, "HEAD"), "HEAD");
});

test("findTextMatches finds case-insensitive and case-sensitive matches", () => {
    assert.deepEqual(findTextMatches("Zcash ZIP 200 and zip 201", "zip", false), [[6, 9], [18, 21]]);
    assert.deepEqual(findTextMatches("Zcash ZIP 200 and zip 201", "ZIP", true), [[6, 9]]);
    assert.deepEqual(findTextMatches("aaaa", "aa", false), [[0, 2], [2, 4]]);
    assert.deepEqual(findTextMatches("hello", "", false), []);
    assert.deepEqual(findTextMatches("hello", "world", false), []);
});
