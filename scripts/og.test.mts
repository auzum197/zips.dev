import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
    computeCardHash,
    computeGlobalHash,
    computeIconHash,
    planCards,
    pruneStaleCards,
    type CardTask,
    type GlobalHashInputs,
    type IconHashInputs,
} from "./og.mjs";

const baseGlobal = (): GlobalHashInputs => ({
    scriptSource: Buffer.from("script-v1"),
    satoriPackageJson: Buffer.from('{"version":"0.63.2"}'),
    resvgPackageJson: Buffer.from('{"version":"2.6.2"}'),
    fontBuffers: [Buffer.from("font-a"), Buffer.from("font-b")],
    index: [{ number: 32, color: "#6de77e", left: 48, top: 44, fade: 0.9 }],
    deflateLevel: 6,
    runtime: { platform: "linux", arch: "x64", zlib: "1.3.1" },
});

const baseIcon = (): IconHashInputs => ({
    scriptSource: Buffer.from("script-v1"),
    resvgPackageJson: Buffer.from('{"version":"2.6.2"}'),
    iconSvg: Buffer.from("<svg/>"),
    runtime: { platform: "linux", arch: "x64" },
});

test("global hash changes when script, fonts, libraries, index, or runtime change", () => {
    const baseline = computeGlobalHash(baseGlobal());

    const changedScript = baseGlobal();
    changedScript.scriptSource = Buffer.from("script-v2");
    assert.notEqual(computeGlobalHash(changedScript), baseline);

    const changedSatori = baseGlobal();
    changedSatori.satoriPackageJson = Buffer.from('{"version":"0.64.0"}');
    assert.notEqual(computeGlobalHash(changedSatori), baseline);

    const changedResvg = baseGlobal();
    changedResvg.resvgPackageJson = Buffer.from('{"version":"2.7.0"}');
    assert.notEqual(computeGlobalHash(changedResvg), baseline);

    const changedFont = baseGlobal();
    changedFont.fontBuffers = [Buffer.from("font-a"), Buffer.from("font-c")];
    assert.notEqual(computeGlobalHash(changedFont), baseline);

    const changedIndex = baseGlobal();
    changedIndex.index = [{ number: 32, color: "#fbc24b", left: 48, top: 44, fade: 0.9 }];
    assert.notEqual(computeGlobalHash(changedIndex), baseline);

    const changedLevel = baseGlobal();
    changedLevel.deflateLevel = 9;
    assert.notEqual(computeGlobalHash(changedLevel), baseline);

    const changedRuntime = baseGlobal();
    changedRuntime.runtime = { platform: "darwin", arch: "arm64", zlib: "1.3.1" };
    assert.notEqual(computeGlobalHash(changedRuntime), baseline);
});

test("card hash changes when title, line, lit numbers, or global hash change", () => {
    const g1 = computeGlobalHash(baseGlobal());
    const card: CardTask = { name: "zip-0032", title: "Shielded HD Wallets", line: "Abstract", visibleLit: [32], indexKey: "32" };
    const h = computeCardHash(g1, card);

    assert.notEqual(computeCardHash(g1, { ...card, title: "Shielded HD Wallets v2" }), h);
    assert.notEqual(computeCardHash(g1, { ...card, line: "Updated abstract" }), h);
    assert.notEqual(computeCardHash(g1, { ...card, indexKey: "32,244" }), h);
    assert.notEqual(computeCardHash(`${g1}-other`, card), h);
});

test("icon hash changes when svg, resvg version, script, or runtime change", () => {
    const baseline = computeIconHash(baseIcon());

    assert.notEqual(computeIconHash({ ...baseIcon(), iconSvg: Buffer.from("<svg viewBox='0 0 32 32'/>") }), baseline);
    assert.notEqual(computeIconHash({ ...baseIcon(), resvgPackageJson: Buffer.from('{"version":"2.7.0"}') }), baseline);
    assert.notEqual(computeIconHash({ ...baseIcon(), scriptSource: Buffer.from("script-v2") }), baseline);
    assert.notEqual(computeIconHash({ ...baseIcon(), runtime: { platform: "darwin", arch: "arm64" } }), baseline);
});

test("planCards skips unchanged non-empty cards and redraws missing, empty, or changed cards", () => {
    const dir = mkdtempSync(join(tmpdir(), "og-plan-"));
    try {
        const g = computeGlobalHash(baseGlobal());
        const cards: CardTask[] = [
            { name: "unchanged", title: "A", line: "B", visibleLit: [], indexKey: "" },
            { name: "changed", title: "C", line: "D", visibleLit: [], indexKey: "" },
            { name: "missing", title: "E", line: "F", visibleLit: [], indexKey: "" },
            { name: "empty", title: "G", line: "H", visibleLit: [], indexKey: "" },
        ];
        writeFileSync(join(dir, "unchanged.png"), Buffer.from([1, 2, 3]));
        writeFileSync(join(dir, "changed.png"), Buffer.from([1, 2, 3]));
        writeFileSync(join(dir, "empty.png"), Buffer.alloc(0));

        const prevManifest = {
            cards: {
                unchanged: computeCardHash(g, cards[0]),
                changed: "stale-hash",
                missing: computeCardHash(g, cards[2]),
                empty: computeCardHash(g, cards[3]),
            },
        };

        const plan = planCards(cards, g, prevManifest, dir);
        assert.deepEqual(plan.dirty.map((c) => c.name), ["changed", "missing", "empty"]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("pruneStaleCards removes obsolete PNGs and keeps expected files and version.txt", () => {
    const dir = mkdtempSync(join(tmpdir(), "og-prune-"));
    try {
        writeFileSync(join(dir, "home.png"), Buffer.from([1]));
        writeFileSync(join(dir, "pr-9999.png"), Buffer.from([1]));
        writeFileSync(join(dir, "version.txt"), "abc123");

        const removed = pruneStaleCards(dir, new Set(["home.png"]));
        assert.deepEqual(removed, ["pr-9999.png"]);
        assert.equal(existsSync(join(dir, "home.png")), true);
        assert.equal(existsSync(join(dir, "pr-9999.png")), false);
        assert.equal(existsSync(join(dir, "version.txt")), true);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
