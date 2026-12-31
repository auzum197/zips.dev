import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { avatarKey, detectImageExt, syncAvatars } from "./avatars.mjs";

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const JPG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP_BYTES = Buffer.from("RIFF\x00\x00\x00\x00WEBP");

test("avatarKey normalizes valid GitHub logins and rejects unsafe names", () => {
    assert.equal(avatarKey("S1nus"), "s1nus");
    assert.equal(avatarKey("evan-forbes"), "evan-forbes");
    assert.equal(avatarKey("a"), "a");
    assert.equal(avatarKey("../etc"), null);
    assert.equal(avatarKey("bad/name"), null);
    assert.equal(avatarKey("-leading"), null);
    assert.equal(avatarKey(""), null);
});

test("detectImageExt identifies image formats from magic bytes", () => {
    assert.equal(detectImageExt(PNG_BYTES), ".png");
    assert.equal(detectImageExt(JPG_BYTES), ".jpg");
    assert.equal(detectImageExt(WEBP_BYTES), ".webp");
    assert.equal(detectImageExt(Buffer.from("plain text")), null);
});

test("syncAvatars saves real extensions, writes hashed manifest, replaces changed format, and prunes stale files", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zipreader-avatars-"));
    const manifestPath = path.join(dir, "manifest.json");
    try {
        fs.writeFileSync(path.join(dir, "stale.png"), PNG_BYTES);
        let calls = 0;
        let dairaFormat: ".png" | ".jpg" = ".png";
        const fetchAvatar = async (login: string) => {
            calls++;
            if (login.toLowerCase() === "daira")
                return dairaFormat === ".png" ? { data: PNG_BYTES, ext: ".png" as const } : { data: JPG_BYTES, ext: ".jpg" as const };
            return { data: JPG_BYTES, ext: ".jpg" as const };
        };
        const first = await syncAvatars(["S1nus", "s1nus", "daira"], { dir, manifestPath, authors: { "Daira-Emma Hopwood": "daira" }, fetchAvatar });
        assert.equal(first.fetched, 2);
        assert.equal(first.reused, 0);
        assert.equal(first.removed, 1);
        assert.equal(first.changed, true);
        assert.equal(calls, 2);
        assert.deepEqual(fs.readdirSync(dir).filter((f) => f !== "manifest.json").sort(), ["daira.png", "s1nus.jpg"]);

        const m1 = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as { authors: Record<string, string>; avatars: Record<string, string> };
        assert.match(m1.avatars.daira, /^\/avatars\/daira\.png\?v=[0-9a-f]{8}$/);
        assert.match(m1.avatars.s1nus, /^\/avatars\/s1nus\.jpg\?v=[0-9a-f]{8}$/);

        const second = await syncAvatars(["S1nus", "daira"], { dir, manifestPath, authors: { "Daira-Emma Hopwood": "daira" }, fetchAvatar });
        assert.equal(second.fetched, 0);
        assert.equal(second.reused, 2);
        assert.equal(second.removed, 0);
        assert.equal(second.changed, false);
        assert.equal(calls, 2);

        dairaFormat = ".jpg";
        const third = await syncAvatars(["S1nus", "daira"], { dir, manifestPath, authors: { "Daira-Emma Hopwood": "daira" }, force: true, fetchAvatar });
        assert.equal(third.changed, true);
        assert.deepEqual(fs.readdirSync(dir).filter((f) => f !== "manifest.json").sort(), ["daira.jpg", "s1nus.jpg"]);
        const m3 = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as { avatars: Record<string, string> };
        assert.match(m3.avatars.daira, /^\/avatars\/daira\.jpg\?v=[0-9a-f]{8}$/);
        assert.notEqual(m3.avatars.daira, m1.avatars.daira);
    }
    finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
