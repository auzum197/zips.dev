import assert from "node:assert/strict";
import test from "node:test";
import { createGitHubClient, mapPool } from "./github.mjs";

test("mapPool bounds concurrency and preserves order", async () => {
    let active = 0;
    let peak = 0;
    const out = await mapPool([1, 2, 3, 4, 5, 6, 7, 8], 3, async (n) => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 10));
        active--;
        return n * 10;
    });
    assert.deepEqual(out, [10, 20, 30, 40, 50, 60, 70, 80]);
    assert.ok(peak <= 3);
    assert.ok(peak >= 2);
});

test("client honors Retry-After on 429 and retries", async () => {
    let clock = 1_000_000;
    const waits: number[] = [];
    let calls = 0;
    const client = createGitHubClient({
        now: () => clock,
        sleep: async (ms) => {
            waits.push(ms);
            clock += ms;
        },
        fetcher: async () => {
            calls++;
            if (calls === 1)
                return new Response("slow down", { status: 429, headers: { "retry-after": "3" } });
            return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "x-ratelimit-remaining": "950" } });
        },
    });
    const data = await client.json<{ ok: boolean }>("https://api.github.com/test");
    assert.deepEqual(data, { ok: true });
    assert.deepEqual(waits, [3_000]);
    assert.equal(client.stats.retries, 1);
    assert.equal(client.stats.rateLimitWaits, 1);
    assert.equal(client.stats.remaining, 950);
});

test("client fails fast when primary rate limit reset exceeds maxWaitMs", async () => {
    const clock = 1_000_000;
    const waits: number[] = [];
    const client = createGitHubClient({
        now: () => clock,
        maxWaitMs: 10_000,
        sleep: async (ms) => { waits.push(ms); },
        fetcher: async () => new Response("rate limited", {
            status: 403,
            headers: {
                "x-ratelimit-remaining": "0",
                "x-ratelimit-reset": String(Math.floor(clock / 1000) + 600),
            },
        }),
    });
    await assert.rejects(() => client.json("https://api.github.com/test"), /rate limit exhausted/);
    assert.deepEqual(waits, []);
    assert.equal(client.stats.requests, 1);
});

test("client retries secondary rate limit with bounded cap and does not retry 404", async () => {
    let clock = 1_000_000;
    const waits: number[] = [];
    const client = createGitHubClient({
        now: () => clock,
        maxRetries: 2,
        jitter: () => 0.5,
        sleep: async (ms) => {
            waits.push(ms);
            clock += ms;
        },
        fetcher: async (url) => {
            if (String(url).endsWith("/missing"))
                return new Response("not found", { status: 404 });
            return new Response("You have exceeded a secondary rate limit", { status: 403 });
        },
    });
    await assert.rejects(() => client.json("https://api.github.com/missing"), /404/);
    assert.equal(client.stats.requests, 1);
    await assert.rejects(() => client.json("https://api.github.com/limited"), /secondary rate limit/);
    assert.equal(client.stats.requests, 4);
    assert.deepEqual(waits, [2_000, 4_000]);
});

test("client retries transient 503 responses", async () => {
    let clock = 1_000_000;
    let calls = 0;
    const client = createGitHubClient({
        now: () => clock,
        jitter: () => 0.5,
        sleep: async (ms) => { clock += ms; },
        fetcher: async () => {
            calls++;
            if (calls < 3)
                return new Response("unavailable", { status: 503 });
            return new Response("diff text", { status: 200 });
        },
    });
    const text = await client.text("https://api.github.com/diff", "application/vnd.github.diff");
    assert.equal(text, "diff text");
    assert.equal(client.stats.retries, 2);
});
