import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { config } from "./config.ts";
import { format, run, type Store } from "./core.ts";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const value = (name: string) => (flag(name) ? Number(args[args.indexOf(`--${name}`) + 1]) : undefined);

const file = new URL("../.state.json", import.meta.url);
if (flag("reset") && existsSync(file)) rmSync(file);

const store: Store = {
    async get(key) {
        if (!existsSync(file)) return null;
        return (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>)[key] ?? null;
    },
    async put(key, text) {
        const all = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>) : {};
        all[key] = text;
        writeFileSync(file, JSON.stringify(all));
    },
};

const quiet = value("quiet");
const local = { ...config, quietMs: quiet === undefined ? config.quietMs : quiet * 1000 };

async function once() {
    const time = new Date().toISOString().slice(11, 19);
    try {
        const report = await run(local, store, {
            token: process.env.GITHUB_TOKEN,
            dispatchToken: process.env.DISPATCH_TOKEN,
            dryRun: !flag("dispatch"),
        });
        for (const line of format(report)) console.log(`${time}  ${line}`);
    } catch (error) {
        console.log(`${time}  ERROR  ${(error as Error).message}`);
    }
}

await once();
const loop = value("loop");
if (loop) setInterval(once, loop * 1000);
