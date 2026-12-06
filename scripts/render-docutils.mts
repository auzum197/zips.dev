/* The reStructuredText converter of `src/lib/render.ts` that runs Python docutils
 * (`rst2fragment.py`). Needs Node and python3; replace this file to convert
 * reStructuredText in another way. */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { RenderError, type RstRenderer } from "../src/lib/render";

const SCRIPT = fileURLToPath(new URL("./rst2fragment.py", import.meta.url));

export const docutilsRst: RstRenderer = (rst) => {
    const res = spawnSync("python3", [SCRIPT], {
        input: rst,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
    });
    if (res.status !== 0)
        throw new RenderError(res.stderr.slice(0, 400));
    return res.stdout;
};

/** The docutils version python3 has. Throws if python3 or docutils is missing. */
export function docutilsVersion(): string {
    const res = spawnSync("python3", ["-c", "import docutils, sys; print(docutils.__version__)"], { encoding: "utf8" });
    if (res.status !== 0)
        throw new Error((res.stderr || res.error?.message || "").trim().slice(0, 200));
    return res.stdout.trim();
}
