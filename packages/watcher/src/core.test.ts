import assert from "node:assert/strict";
import { test } from "node:test";
import { diff, run, type Config, type Options, type Snapshot, type Store } from "./core.ts";

const MINUTE = 60_000;
const START = 1_800_000_000_000;

const config: Config = {
    upstream: { repo: "zcash/zips", branch: "main" },
    watched: [{ repo: "other/zips", number: 5 }],
    target: { repo: "site/repo", eventType: "zips-push" },
    site: { repo: "site/repo", branch: "main" },
    quietMs: 2 * MINUTE,
    maxWaitMs: 10 * MINUTE,
};

interface Pull {
    number: number;
    sha: string;
    title?: string;
    type?: string;
}

interface World {
    main: string;
    pulls: Pull[];
    watched: { sha: string; state: string };
    site: Snapshot;
}

const world = (over: Partial<World> = {}): World => ({
    main: "m1",
    pulls: [{ number: 1, sha: "a1" }, { number: 2, sha: "b1" }],
    watched: { sha: "w1", state: "open" },
    site: { main: "m1", pulls: { "zcash/zips#1": "a1", "zcash/zips#2": "b1", "other/zips#5": "w1" } },
    ...over,
});

function fakeStore() {
    const data = new Map<string, string>();
    const store: Store & { puts: number } = {
        puts: 0,
        async get(key) {
            return data.get(key) ?? null;
        },
        async put(key, value) {
            store.puts++;
            data.set(key, value);
        },
    };
    return store;
}

function fakeGitHub(state: World) {
    const calls: { method: string; url: string; body?: string }[] = [];
    const tagged = (request: Headers, body: string, tag: string) =>
        request.get("if-none-match") === tag
            ? new Response(null, { status: 304, headers: { "x-ratelimit-remaining": "59" } })
            : new Response(body, { status: 200, headers: { etag: tag, "x-ratelimit-remaining": "59" } });
    const site = (repo: string) =>
        Object.entries(state.site.pulls)
            .filter(([key]) => key.startsWith(`${repo}#`))
            .map(([key, headSha]) => ({ repo, number: Number(key.split("#")[1]), headSha }));
    const fetcher = (async (...[input, init]: Parameters<typeof fetch>) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const headers = new Headers(init?.headers);
        calls.push({ method, url, body: typeof init?.body === "string" ? init.body : undefined });
        if (url === "https://api.github.com/repos/zcash/zips/commits/main") return tagged(headers, state.main, `"${state.main}"`);
        if (url === "https://api.github.com/repos/zcash/zips/pulls?state=open&per_page=100&page=1") {
            const body = JSON.stringify(state.pulls.map((p) => ({ number: p.number, title: p.title ?? `Pull ${p.number}`, head: { sha: p.sha }, user: { type: p.type ?? "User" } })));
            return tagged(headers, body, `"${body}"`);
        }
        if (url === "https://api.github.com/repos/other/zips/pulls/5") {
            const body = JSON.stringify({ state: state.watched.state, title: "Watched", head: { sha: state.watched.sha } });
            return tagged(headers, body, `"${body}"`);
        }
        if (url === "https://raw.githubusercontent.com/site/repo/main/content/prs.json")
            return new Response(JSON.stringify({ commit: state.site.main, prs: site("zcash/zips") }));
        if (url === "https://raw.githubusercontent.com/site/repo/main/content/external.json")
            return new Response(JSON.stringify({ prs: site("other/zips") }));
        if (url === "https://api.github.com/repos/site/repo/dispatches" && method === "POST") return new Response(null, { status: 204 });
        return new Response("not found", { status: 404 });
    }) as typeof fetch;
    return { fetcher, calls, dispatches: () => calls.filter((c) => c.method === "POST") };
}

function setup(over: Partial<World> = {}) {
    const state = world(over);
    const store = fakeStore();
    const github = fakeGitHub(state);
    const at = (minutes: number, options: Partial<Options> = {}) =>
        run(config, store, { dryRun: false, dispatchToken: "token", fetch: github.fetcher, now: START + minutes * MINUTE, ...options });
    return { state, store, github, at };
}

const kinds = (changes: { kind: string; key: string }[]) => changes.map((c) => `${c.kind} ${c.key}`);

test("no difference between two equal snapshots", () => {
    const snapshot = { main: "m1", pulls: { "zcash/zips#1": "a1" } };
    assert.deepEqual(diff(snapshot, structuredClone(snapshot)), []);
});

test("the difference has the new, updated and closed pull requests and the moved main", () => {
    const from = { main: "m1", pulls: { "zcash/zips#1": "a1", "zcash/zips#2": "b1" } };
    const to = { main: "m2", pulls: { "zcash/zips#1": "a2", "zcash/zips#3": "c1" } };
    assert.deepEqual(diff(from, to, { "zcash/zips#1": "One", "zcash/zips#2": "Two", "zcash/zips#3": "Three" }), [
        { kind: "main", key: "main", from: "m1", to: "m2" },
        { kind: "updated", key: "zcash/zips#1", from: "a1", to: "a2", title: "One" },
        { kind: "new", key: "zcash/zips#3", to: "c1", title: "Three" },
        { kind: "closed", key: "zcash/zips#2", from: "b1", title: "Two" },
    ]);
});

test("the first run starts from the snapshots of the site", async () => {
    const { at, github } = setup();
    const report = await at(0);
    assert.equal(report.status, "seeded");
    assert.deepEqual(report.changes, []);
    assert.equal(report.openPulls, 3);
    assert.equal(report.main, "m1");
    assert.equal(github.calls.filter((c) => c.url.startsWith("https://raw.githubusercontent.com/")).length, 2);
    await at(1);
    assert.equal(github.calls.filter((c) => c.url.startsWith("https://raw.githubusercontent.com/")).length, 2);
});

test("a site that is behind on the first run starts the wait", async () => {
    const { at, github } = setup({ main: "m2", site: { main: "m1", pulls: { "zcash/zips#1": "a0", "zcash/zips#9": "z1", "other/zips#5": "w1" } } });
    const first = await at(0);
    assert.equal(first.status, "waiting");
    assert.deepEqual(kinds(first.changes), ["main main", "updated zcash/zips#1", "new zcash/zips#2", "closed zcash/zips#9"]);
    assert.equal((await at(2)).status, "fired");
    assert.equal(github.dispatches().length, 1);
});

test("the trigger waits for the quiet period", async () => {
    const { at, state, github } = setup();
    await at(0);
    state.pulls[0].sha = "a2";
    const first = await at(1);
    assert.equal(first.status, "waiting");
    assert.equal(first.fireInSeconds, 120);
    assert.equal((await at(2)).fireInSeconds, 60);
    assert.equal(github.dispatches().length, 0);
    const fired = await at(3);
    assert.equal(fired.status, "fired");
    assert.deepEqual(kinds(fired.changes), ["updated zcash/zips#1"]);
    assert.equal(github.dispatches().length, 1);
    assert.deepEqual(JSON.parse(github.dispatches()[0].body ?? ""), {
        event_type: "zips-push",
        client_payload: { source: "zipreader-watcher", changes: ["updated zcash/zips#1"] },
    });
    assert.equal((await at(4)).status, "idle");
    assert.equal(github.dispatches().length, 1);
});

test("a further change starts the quiet period again", async () => {
    const { at, state } = setup();
    await at(0);
    state.pulls[0].sha = "a2";
    await at(1);
    state.pulls[0].sha = "a3";
    assert.equal((await at(2)).fireInSeconds, 120);
    assert.equal((await at(3)).status, "waiting");
    assert.equal((await at(4)).status, "fired");
});

test("the trigger goes after the maximum wait while changes keep coming", async () => {
    const { at, state, github } = setup();
    await at(0);
    for (let minute = 1; minute <= 10; minute++) {
        state.main = `m${minute + 1}`;
        assert.equal((await at(minute)).status, "waiting");
    }
    state.main = "m12";
    const fired = await at(11);
    assert.equal(fired.status, "fired");
    assert.equal(github.dispatches().length, 1);
    assert.equal((await at(12)).status, "idle");
});

test("a change that goes back before the trigger sends nothing", async () => {
    const { at, state, github } = setup();
    await at(0);
    state.pulls[0].sha = "a2";
    assert.equal((await at(1)).status, "waiting");
    state.pulls[0].sha = "a1";
    assert.equal((await at(2)).status, "idle");
    assert.equal((await at(9)).status, "idle");
    assert.equal(github.dispatches().length, 0);
});

test("closed pull requests and a closed watched pull request are changes", async () => {
    const { at, state } = setup();
    await at(0);
    state.pulls.pop();
    state.watched.state = "closed";
    assert.deepEqual(kinds((await at(1)).changes), ["closed zcash/zips#2", "closed other/zips#5"]);
});

test("a pull request that a bot opened starts nothing", async () => {
    const { at, state, github } = setup();
    await at(0);
    state.pulls.push({ number: 7, sha: "d1", type: "Bot" });
    const added = await at(1);
    assert.equal(added.status, "idle");
    assert.equal(added.openPulls, 3);
    state.pulls[2].sha = "d2";
    assert.equal((await at(2)).status, "idle");
    state.pulls.pop();
    assert.equal((await at(3)).status, "idle");
    assert.equal(github.dispatches().length, 0);
});

test("a bot pull request in the snapshots of the site is not a closed one", async () => {
    const { at } = setup({
        pulls: [{ number: 1, sha: "a1" }, { number: 2, sha: "b1" }, { number: 7, sha: "d1", type: "Bot" }],
        site: { main: "m1", pulls: { "zcash/zips#1": "a1", "zcash/zips#2": "b1", "zcash/zips#7": "d1", "other/zips#5": "w1" } },
    });
    const report = await at(0);
    assert.equal(report.status, "seeded");
    assert.deepEqual(report.changes, []);
});

test("a dry run and a run with no dispatch token send nothing and report one time", async () => {
    for (const options of [{ dryRun: true }, { dispatchToken: undefined }]) {
        const { at, state, github } = setup();
        await at(0, options);
        state.main = "m2";
        await at(1, options);
        assert.equal((await at(3, options)).status, "would-fire");
        assert.equal((await at(4, options)).status, "idle");
        assert.equal(github.dispatches().length, 0);
    }
});

test("a trigger that fails is sent again on the next run", async () => {
    const { at, state, github } = setup();
    await at(0);
    state.main = "m2";
    await at(1);
    const failing = (async (...[input, init]: Parameters<typeof fetch>) =>
        init?.method === "POST" ? new Response("no", { status: 403 }) : github.fetcher(input, init)) as typeof fetch;
    await assert.rejects(at(3, { fetch: failing }), /trigger failed: 403/);
    assert.equal((await at(4)).status, "fired");
    assert.equal(github.dispatches().length, 1);
});

test("the state is written only when it changed", async () => {
    const { at, state, store } = setup();
    assert.equal((await at(0)).stateChanged, true);
    assert.equal(store.puts, 1);
    const idle = await at(1);
    assert.equal(idle.stateChanged, false);
    assert.equal(idle.notModified, idle.requests);
    await at(2);
    assert.equal(store.puts, 1);
    state.pulls[0].sha = "a2";
    assert.equal((await at(3)).stateChanged, true);
    assert.equal(store.puts, 2);
    await at(4);
    assert.equal(store.puts, 2);
    assert.equal((await at(5)).status, "fired");
    assert.equal(store.puts, 3);
    await at(6);
    assert.equal(store.puts, 3);
});
