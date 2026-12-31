import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { avatarKey, syncAvatars } from "./avatars.mjs";

test("avatarKey normalizes valid GitHub logins and rejects unsafe names", () => {
    assert.equal(avatarKey("S1nus"), "s1nus");
    assert.equal(avatarKey("evan-forbes"), "evan-forbes");
    assert.equal(avatarKey("a"), "a");
    assert.equal(avatarKey("../etc"), null);
    assert.equal(avatarKey("bad/name"), null);
    assert.equal(avatarKey("-leading"), null);
    assert.equal(avatarKey(""), null);
});

test("syncAvatars fetches missing avatars, reuses cached ones, and prunes stale files", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zipreader-avatars-"));
    try {
        fs.writeFileSync(path.join(dir, "stale.png"), Buffer.from("old"));
        let calls = 0;
        const fetchAvatar = async (login: string) => {
            calls++;
            return Buffer.from(`png:${login}`);
        };
        const first = await syncAvatars(["S1nus", "s1nus", "daira"], { dir, fetchAvatar });
        assert.equal(first.fetched, 2);
        assert.equal(first.reused, 0);
        assert.equal(first.removed, 1);
        assert.equal(first.changed, true);
        assert.equal(calls, 2);
        assert.deepEqual(fs.readdirSync(dir).sort(), ["daira.png", "s1nus.png"]);

        const second = await syncAvatars(["S1nus", "daira"], { dir, fetchAvatar });
        assert.equal(second.fetched, 0);
        assert.equal(second.reused, 2);
        assert.equal(second.removed, 0);
        assert.equal(second.changed, false);
        assert.equal(calls, 2);
    }
    finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
