import { cp, readdir, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "..", "..", "out");
const site = join(here, "..", "site");
const skipped = new Set(["zip", "prs", "drafts", "external", "upgrades", "es", "og", "pagefind"]);

try {
    await stat(join(out, "preview", "draft", "index.html"));
}
catch {
    console.error("No static build in out/. Run pnpm build in the repository root.");
    process.exit(1);
}

await rm(site, { recursive: true, force: true });
for (const part of await readdir(out))
    if (!skipped.has(part))
        await cp(join(out, part), join(site, part), { recursive: true });
console.log(`Copied the preview build to ${site}`);
