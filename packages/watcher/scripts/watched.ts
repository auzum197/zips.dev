import { readFileSync, writeFileSync } from "node:fs";
import yaml from "js-yaml";

const source = new URL("../../../data/sources.yaml", import.meta.url);
const target = new URL("../src/watched.json", import.meta.url);

const file = (yaml.load(readFileSync(source, "utf8")) as { pulls?: unknown[] } | null) ?? {};
const seen = new Set<string>();
const watched = (file.pulls ?? []).map((raw) => {
    const { repo, number } = raw as { repo?: unknown; number?: unknown };
    if (typeof repo !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(repo))
        throw new Error(`watched: sources.yaml entry needs repo "owner/name": ${JSON.stringify(raw)}`);
    if (typeof number !== "number" || !Number.isInteger(number) || number <= 0)
        throw new Error(`watched: sources.yaml ${repo} needs a positive integer "number"`);
    if (seen.has(`${repo}#${number}`))
        throw new Error(`watched: duplicate sources.yaml entry ${repo}#${number}`);
    seen.add(`${repo}#${number}`);
    return { repo, number };
});

writeFileSync(target, `${JSON.stringify(watched, null, 4)}\n`);
console.log(`watched: ${watched.map((w) => `${w.repo}#${w.number}`).join(", ") || "none"}`);
