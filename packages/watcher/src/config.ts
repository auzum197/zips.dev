import type { Config } from "./core.ts";
import watched from "./watched.json" with { type: "json" };

export const config: Config = {
    upstream: { repo: "zcash/zips", branch: "main" },
    watched,
    target: { repo: "auzum197/zips.dev", eventType: "zips-push" },
    site: { repo: "auzum197/zips.dev", branch: "main" },
    quietMs: 2 * 60_000,
    maxWaitMs: 10 * 60_000,
};
