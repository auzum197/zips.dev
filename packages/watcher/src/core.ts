export interface Store {
    get(key: string): Promise<string | null>;
    put(key: string, value: string): Promise<void>;
}

export interface Config {
    upstream: { repo: string; branch: string };
    watched: { repo: string; number: number }[];
    target: { repo: string; eventType: string };
    site: { repo: string; branch: string };
    quietMs: number;
    maxWaitMs: number;
}

export interface Options {
    token?: string;
    dispatchToken?: string;
    dryRun: boolean;
    now?: number;
    fetch?: typeof fetch;
}

export interface Snapshot {
    main: string;
    pulls: Record<string, string>;
}

interface State {
    built: Snapshot | null;
    seen: Snapshot | null;
    titles: Record<string, string>;
    lastChangeAt: number;
    pendingSince: number;
    lastFiredAt: number;
    cache: Record<string, { etag: string; data: unknown }>;
}

export interface Change {
    kind: "main" | "new" | "updated" | "closed";
    key: string;
    from?: string;
    to?: string;
    title?: string;
}

export interface Report {
    status: "idle" | "waiting" | "fired" | "would-fire" | "seeded";
    changes: Change[];
    fireInSeconds?: number;
    openPulls: number;
    main: string;
    requests: number;
    notModified: number;
    rateRemaining: string | null;
    stateChanged: boolean;
}

const STATE_KEY = "state";
const API = "https://api.github.com";
const EMPTY: State = { built: null, seen: null, titles: {}, lastChangeAt: 0, pendingSince: 0, lastFiredAt: 0, cache: {} };

type PullRow = [number: number, sha: string, title: string, bot: boolean];
type Fetch = typeof fetch;

class GitHub {
    requests = 0;
    notModified = 0;
    rateRemaining: string | null = null;

    private cache: State["cache"];
    private token?: string;
    private fetcher: Fetch;

    constructor(cache: State["cache"], fetcher: Fetch, token?: string) {
        this.cache = cache;
        this.fetcher = fetcher;
        this.token = token;
    }

    async get<T>(path: string, reduce: (response: Response) => Promise<T>, accept = "application/vnd.github+json"): Promise<T> {
        const url = API + path;
        const cached = this.cache[url];
        const headers: Record<string, string> = {
            accept,
            "user-agent": "zipreader-watcher",
            "x-github-api-version": "2022-11-28",
        };
        if (this.token) headers.authorization = `Bearer ${this.token}`;
        if (cached) headers["if-none-match"] = cached.etag;

        const response = await this.fetcher(url, { headers });
        this.requests++;
        this.rateRemaining = response.headers.get("x-ratelimit-remaining") ?? this.rateRemaining;
        if (response.status === 304 && cached) {
            this.notModified++;
            return cached.data as T;
        }
        if (!response.ok) throw new Error(`GitHub ${response.status} for ${path}: ${(await response.text()).slice(0, 200)}`);
        const data = await reduce(response);
        const etag = response.headers.get("etag");
        if (etag) this.cache[url] = { etag, data };
        return data;
    }
}

const pullKey = (repo: string, number: number) => `${repo}#${number}`;

async function observe(config: Config, github: GitHub): Promise<{ snapshot: Snapshot; titles: Record<string, string>; bots: string[] }> {
    const { repo, branch } = config.upstream;
    const pulls: Record<string, string> = {};
    const titles: Record<string, string> = {};
    const bots: string[] = [];

    const main = await github.get(`/repos/${repo}/commits/${branch}`, (r) => r.text(), "application/vnd.github.sha");

    for (let page = 1; ; page++) {
        const rows = await github.get<PullRow[]>(`/repos/${repo}/pulls?state=open&per_page=100&page=${page}`, async (r) =>
            ((await r.json()) as { number: number; title: string; head: { sha: string }; user: { type: string } | null }[]).map((p) => [
                p.number,
                p.head.sha,
                p.title,
                p.user?.type === "Bot",
            ])
        );
        for (const [number, sha, title, bot] of rows) {
            if (bot) {
                bots.push(pullKey(repo, number));
                continue;
            }
            pulls[pullKey(repo, number)] = sha;
            titles[pullKey(repo, number)] = title;
        }
        if (rows.length < 100) break;
    }

    for (const watched of config.watched) {
        const pull = await github.get(`/repos/${watched.repo}/pulls/${watched.number}`, async (r) => {
            const p = (await r.json()) as { state: string; title: string; head: { sha: string } };
            return { state: p.state, sha: p.head.sha, title: p.title };
        });
        const key = pullKey(watched.repo, watched.number);
        if (pull.state === "open") pulls[key] = pull.sha;
        titles[key] = pull.title;
    }
    return { snapshot: { main, pulls }, titles, bots };
}

async function readSite(config: Config, fetcher: Fetch, token?: string): Promise<Snapshot> {
    const raw = `https://raw.githubusercontent.com/${config.site.repo}/${config.site.branch}/content`;
    const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
    const read = async (file: string) => {
        const response = await fetcher(`${raw}/${file}`, { headers });
        if (!response.ok) throw new Error(`site snapshot ${file}: ${response.status}`);
        return (await response.json()) as { commit?: string; prs: { repo: string; number: number; headSha: string }[] };
    };
    const [upstream, external] = await Promise.all([read("prs.json"), read("external.json")]);
    const pulls: Record<string, string> = {};
    for (const p of [...upstream.prs, ...external.prs]) pulls[pullKey(p.repo, p.number)] = p.headSha;
    return { main: upstream.commit ?? "", pulls };
}

export function diff(from: Snapshot, to: Snapshot, titles: Record<string, string> = {}): Change[] {
    const changes: Change[] = [];
    if (from.main !== to.main) changes.push({ kind: "main", key: "main", from: from.main, to: to.main });
    for (const [key, sha] of Object.entries(to.pulls)) {
        const before = from.pulls[key];
        if (!before) changes.push({ kind: "new", key, to: sha, title: titles[key] });
        else if (before !== sha) changes.push({ kind: "updated", key, from: before, to: sha, title: titles[key] });
    }
    for (const [key, sha] of Object.entries(from.pulls)) {
        if (!(key in to.pulls)) changes.push({ kind: "closed", key, from: sha, title: titles[key] });
    }
    return changes;
}

async function dispatch(config: Config, fetcher: Fetch, token: string, changes: Change[]): Promise<void> {
    const response = await fetcher(`${API}/repos/${config.target.repo}/dispatches`, {
        method: "POST",
        headers: {
            accept: "application/vnd.github+json",
            authorization: `Bearer ${token}`,
            "user-agent": "zipreader-watcher",
            "x-github-api-version": "2022-11-28",
        },
        body: JSON.stringify({
            event_type: config.target.eventType,
            client_payload: { source: "zipreader-watcher", changes: changes.slice(0, 20).map((c) => `${c.kind} ${c.key}`) },
        }),
    });
    if (!response.ok) throw new Error(`trigger failed: ${response.status} ${(await response.text()).slice(0, 200)}`);
}

export async function run(config: Config, store: Store, options: Options): Promise<Report> {
    const now = options.now ?? Date.now();
    const loaded = await store.get(STATE_KEY);
    const state: State = loaded ? { ...EMPTY, ...(JSON.parse(loaded) as State) } : structuredClone(EMPTY);

    const fetcher: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
    const github = new GitHub(state.cache, fetcher, options.token);
    const { snapshot, titles, bots } = await observe(config, github);
    state.titles = titles;

    let seeded = false;
    if (!state.built) {
        state.built = await readSite(config, fetcher, options.token);
        for (const key of bots) delete state.built.pulls[key];
        seeded = true;
    }
    if (!state.seen || diff(state.seen, snapshot).length > 0) {
        state.seen = snapshot;
        state.lastChangeAt = now;
    }

    const changes = diff(state.built, state.seen, titles);
    let status: Report["status"] = seeded ? "seeded" : "idle";
    let fireInSeconds: number | undefined;

    if (changes.length === 0) {
        state.pendingSince = 0;
    } else {
        if (!state.pendingSince) state.pendingSince = now;
        const quietLeft = state.lastChangeAt + config.quietMs - now;
        const maxLeft = state.pendingSince + config.maxWaitMs - now;
        if (quietLeft <= 0 || maxLeft <= 0) {
            if (options.dryRun || !options.dispatchToken) {
                status = "would-fire";
            } else {
                await dispatch(config, fetcher, options.dispatchToken, changes);
                status = "fired";
                state.lastFiredAt = now;
            }
            state.built = state.seen;
            state.pendingSince = 0;
        } else {
            status = "waiting";
            fireInSeconds = Math.ceil(Math.min(quietLeft, maxLeft) / 1000);
        }
    }

    const next = JSON.stringify(state);
    const stateChanged = next !== loaded;
    if (stateChanged) await store.put(STATE_KEY, next);

    return {
        status,
        changes,
        fireInSeconds,
        openPulls: Object.keys(snapshot.pulls).length,
        main: snapshot.main,
        requests: github.requests,
        notModified: github.notModified,
        rateRemaining: github.rateRemaining,
        stateChanged,
    };
}

export function format(report: Report): string[] {
    const short = (sha?: string) => (sha ? sha.slice(0, 8) : "-");
    const lines = [
        `${report.status.toUpperCase()}  upstream ${short(report.main)}, ${report.openPulls} open pull requests  ` +
            `[${report.requests} requests, ${report.notModified} not modified, rate left ${report.rateRemaining ?? "?"}]`,
    ];
    for (const c of report.changes) {
        const title = c.title ? `  ${c.title.slice(0, 70)}` : "";
        if (c.kind === "main") lines.push(`  main     ${short(c.from)} -> ${short(c.to)}`);
        else if (c.kind === "new") lines.push(`  new      ${c.key} ${short(c.to)}${title}`);
        else if (c.kind === "updated") lines.push(`  updated  ${c.key} ${short(c.from)} -> ${short(c.to)}${title}`);
        else lines.push(`  closed   ${c.key} ${short(c.from)}${title}`);
    }
    if (report.status === "waiting") lines.push(`  trigger in ${report.fireInSeconds} s if nothing else changes`);
    if (report.status === "would-fire") lines.push(`  dry run: the trigger was not sent`);
    return lines;
}
