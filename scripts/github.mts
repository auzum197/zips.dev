export const GITHUB_CONCURRENCY = 16;
export const GITHUB_MAX_RETRIES = 3;
export const GITHUB_MAX_WAIT_MS = 60_000;
export const GITHUB_TIMEOUT_MS = 30_000;
export const GITHUB_LOW_REMAINING = 100;
export const GITHUB_LOW_PACE_MS = 250;

export interface GitHubStats {
    requests: number;
    retries: number;
    rateLimitWaits: number;
    remaining: number | null;
    resetAt: number | null;
}

export interface GitHubClientOptions {
    token?: string;
    userAgent?: string;
    maxRetries?: number;
    maxWaitMs?: number;
    timeoutMs?: number;
    fetcher?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
    jitter?: () => number;
}

export interface GitHubClient {
    stats: GitHubStats;
    request(url: string, accept?: string): Promise<Response>;
    json<T>(url: string): Promise<T>;
    text(url: string, accept?: string): Promise<string>;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const TRANSIENT_STATUS = new Set([500, 502, 503, 504]);

function parseNumberHeader(headers: Headers, name: string): number | null {
    const raw = headers.get(name);
    if (raw === null || raw.trim() === "")
        return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
}

export function createGitHubClient(options: GitHubClientOptions = {}): GitHubClient {
    const fetcher = options.fetcher ?? fetch;
    const sleep = options.sleep ?? defaultSleep;
    const now = options.now ?? (() => Date.now());
    const jitter = options.jitter ?? (() => Math.random());
    const maxRetries = options.maxRetries ?? GITHUB_MAX_RETRIES;
    const maxWaitMs = options.maxWaitMs ?? GITHUB_MAX_WAIT_MS;
    const timeoutMs = options.timeoutMs ?? GITHUB_TIMEOUT_MS;
    const userAgent = options.userAgent ?? "zips.dev-sync";
    const baseHeaders: Record<string, string> = {
        Accept: "application/vnd.github+json",
        "User-Agent": userAgent,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    };

    const stats: GitHubStats = {
        requests: 0,
        retries: 0,
        rateLimitWaits: 0,
        remaining: null,
        resetAt: null,
    };
    let gateUntil = 0;

    async function waitForGate(): Promise<void> {
        for (;;) {
            const wait = gateUntil - now();
            if (wait <= 0)
                return;
            await sleep(wait);
        }
    }

    function pushGate(delayMs: number): void {
        const until = now() + delayMs;
        if (until > gateUntil)
            gateUntil = until;
    }

    async function request(url: string, accept?: string): Promise<Response> {
        const headers = accept ? { ...baseHeaders, Accept: accept } : baseHeaders;
        for (let attempt = 0; ; attempt++) {
            await waitForGate();
            if (stats.remaining !== null && stats.remaining <= GITHUB_LOW_REMAINING && stats.remaining > 0)
                pushGate(GITHUB_LOW_PACE_MS);

            stats.requests++;
            let res: Response;
            try {
                res = await fetcher(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
            }
            catch (err) {
                if (attempt >= maxRetries)
                    throw err;
                const backoff = Math.round(1_000 * 2 ** attempt * (0.75 + jitter() * 0.5));
                stats.retries++;
                await sleep(Math.min(backoff, maxWaitMs));
                continue;
            }

            const remaining = parseNumberHeader(res.headers, "x-ratelimit-remaining");
            const resetAt = parseNumberHeader(res.headers, "x-ratelimit-reset");
            if (remaining !== null)
                stats.remaining = remaining;
            if (resetAt !== null)
                stats.resetAt = resetAt;

            if (res.ok)
                return res;

            const retryAfterSec = parseNumberHeader(res.headers, "retry-after");
            const isRateStatus = res.status === 429 || res.status === 403;

            if (isRateStatus) {
                if (retryAfterSec !== null) {
                    const waitMs = Math.max(1_000, Math.ceil(retryAfterSec) * 1_000);
                    if (waitMs > maxWaitMs || attempt >= maxRetries)
                        throw new Error(`${res.status} ${res.statusText} (Retry-After ${retryAfterSec}s) for ${url}`);
                    stats.retries++;
                    stats.rateLimitWaits++;
                    pushGate(waitMs);
                    continue;
                }
                if (remaining === 0 && resetAt !== null) {
                    const waitMs = Math.max(1_000, resetAt * 1_000 - now() + 1_000);
                    if (waitMs > maxWaitMs || attempt >= maxRetries)
                        throw new Error(`${res.status} ${res.statusText} (rate limit exhausted, resets in ${Math.ceil(waitMs / 1000)}s) for ${url}`);
                    stats.retries++;
                    stats.rateLimitWaits++;
                    pushGate(waitMs);
                    continue;
                }
                const detail = await res.text().catch(() => "");
                if (/rate limit|secondary rate|abuse/i.test(detail)) {
                    if (attempt >= maxRetries)
                        throw new Error(`${res.status} ${res.statusText} (secondary rate limit) for ${url}`);
                    const backoff = Math.round(2_000 * 2 ** attempt * (0.75 + jitter() * 0.5));
                    stats.retries++;
                    stats.rateLimitWaits++;
                    pushGate(Math.min(backoff, maxWaitMs));
                    continue;
                }
                throw new Error(`${res.status} ${res.statusText} for ${url}`);
            }

            if (TRANSIENT_STATUS.has(res.status) && attempt < maxRetries) {
                const backoff = Math.round(1_000 * 2 ** attempt * (0.75 + jitter() * 0.5));
                stats.retries++;
                await sleep(Math.min(backoff, maxWaitMs));
                continue;
            }

            throw new Error(`${res.status} ${res.statusText} for ${url}`);
        }
    }

    return {
        stats,
        request,
        async json<T>(url: string): Promise<T> {
            return (await request(url)).json() as Promise<T>;
        },
        async text(url: string, accept?: string): Promise<string> {
            return (await request(url, accept)).text();
        },
    };
}

export async function mapPool<T, R>(items: readonly T[], concurrency: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
    const results = new Array<R>(items.length);
    let next = 0;
    const worker = async (): Promise<void> => {
        while (next < items.length) {
            const index = next++;
            results[index] = await fn(items[index], index);
        }
    };
    const count = Math.max(1, Math.min(concurrency, items.length));
    if (items.length === 0)
        return results;
    await Promise.all(Array.from({ length: count }, worker));
    return results;
}
