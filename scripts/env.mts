import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** Load `.env.local` (GLM_KEY for the translation, GITHUB_TOKEN for the
 *  sync). The file sits in the main checkout; a git worktree does not have
 *  its own. A variable that the environment already has keeps its value. */
export function loadEnv(root: string): void {
    const candidates = [path.join(root, ".env.local")];
    const common = spawnSync("git", ["-C", root, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" });
    if (common.status === 0)
        candidates.push(path.join(path.dirname(common.stdout.trim()), ".env.local"));
    for (const file of candidates) {
        if (fs.existsSync(file)) {
            process.loadEnvFile(file);
            return;
        }
    }
}
