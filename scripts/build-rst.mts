#!/usr/bin/env node
/* Builds public/rst/<hash>/: what the preview page needs to convert
 * reStructuredText in the browser (src/lib/rst.ts).
 *
 *   pnpm build:rst
 *
 *   pyodide.mjs, pyodide.asm.mjs, pyodide.asm.wasm   Pyodide (CPython as WebAssembly), from the npm package
 *   python_stdlib.zip    its standard library, compiled to bytecode
 *   docutils.zip         docutils, the version of scripts/requirements.txt, compiled to bytecode
 *   pyodide-lock.json    the lock file with no packages; the loader asks for it
 *   rst2fragment.py      the converter of the sync
 *   worker.js, convert.mjs   scripts/rst/
 *   NOTICE.txt, docutils-COPYING.rst   the licences
 *
 * Needs Node and the network (the docutils wheel comes from PyPI); no Python:
 * Pyodide runs here to compile the modules. Without this directory the site
 * builds, and the preview page refuses reStructuredText files.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPyodide } from "pyodide";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SCRIPTS = path.join(ROOT, "scripts");
const OUT = path.join(ROOT, "public", "rst");
const PYODIDE = path.dirname(createRequire(import.meta.url).resolve("pyodide/package.json"));
const pyodideVersion = (JSON.parse(fs.readFileSync(path.join(PYODIDE, "package.json"), "utf8")) as { version: string }).version;

/** The docutils of scripts/requirements.txt. */
export function docutilsRequirement(): { version: string; sha256: string } {
    const pin = /^docutils==(\S+)\s+--hash=sha256:([0-9a-f]{64})\s*$/m.exec(fs.readFileSync(path.join(SCRIPTS, "requirements.txt"), "utf8"));
    if (!pin)
        throw new Error("build-rst: scripts/requirements.txt needs `docutils==<version> --hash=sha256:<hash>`");
    return { version: pin[1], sha256: pin[2] };
}

async function docutilsWheel(): Promise<Uint8Array> {
    const { version, sha256 } = docutilsRequirement();
    const cache = path.join(ROOT, "node_modules", ".cache", "zipreader", `docutils-${version}.whl`);
    let wheel: Uint8Array | undefined = fs.existsSync(cache) ? new Uint8Array(fs.readFileSync(cache)) : undefined;
    if (!wheel) {
        const release = (await (await fetch(`https://pypi.org/pypi/docutils/${version}/json`)).json()) as { urls: { url: string; digests: { sha256: string } }[] };
        const file = release.urls.find((f) => f.digests.sha256 === sha256);
        if (!file)
            throw new Error(`build-rst: PyPI has no docutils ${version} file with the hash of scripts/requirements.txt`);
        wheel = new Uint8Array(await (await fetch(file.url)).arrayBuffer());
    }
    if (createHash("sha256").update(wheel).digest("hex") !== sha256)
        throw new Error(`build-rst: the docutils ${version} wheel does not have the hash of scripts/requirements.txt`);
    fs.mkdirSync(path.dirname(cache), { recursive: true });
    fs.writeFileSync(cache, wheel);
    return wheel;
}

async function main(): Promise<void> {
    const { version } = docutilsRequirement();
    const pyodide = await loadPyodide();
    pyodide.FS.mkdirTree("/work/wheel");
    pyodide.unpackArchive(await docutilsWheel(), "zip", { extractDir: "/work/wheel" });
    pyodide.runPython(fs.readFileSync(path.join(SCRIPTS, "rst", "compile.py"), "utf8"));

    const lock = JSON.parse(fs.readFileSync(path.join(PYODIDE, "pyodide-lock.json"), "utf8")) as { info: { python: string } };
    const files = new Map<string, Uint8Array | string>();
    for (const f of ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm"])
        files.set(f, fs.readFileSync(path.join(PYODIDE, f)));
    for (const f of ["python_stdlib.zip", "docutils.zip"])
        files.set(f, pyodide.FS.readFile(`/work/${f}`) as Uint8Array);
    files.set("pyodide-lock.json", JSON.stringify({ info: lock.info, packages: {} }));
    files.set("rst2fragment.py", fs.readFileSync(path.join(SCRIPTS, "rst2fragment.py")));
    files.set("worker.js", fs.readFileSync(path.join(SCRIPTS, "rst", "worker.mjs")));
    files.set("convert.mjs", fs.readFileSync(path.join(SCRIPTS, "rst", "convert.mjs")));
    files.set("docutils-COPYING.rst", pyodide.FS.readFile(`/work/wheel/docutils-${version}.dist-info/licenses/COPYING.rst`) as Uint8Array);
    files.set("NOTICE.txt", [
        "The files of this directory convert reStructuredText in the browser.",
        "",
        `Pyodide ${pyodideVersion} (pyodide.mjs, pyodide.asm.mjs, pyodide.asm.wasm): Mozilla Public License 2.0.`,
        `  Source: https://github.com/pyodide/pyodide/tree/${pyodideVersion}`,
        `CPython ${lock.info.python} (in pyodide.asm.wasm, and python_stdlib.zip as bytecode): Python Software Foundation License 2.0.`,
        "  Source: https://github.com/python/cpython",
        `docutils ${version} (docutils.zip, as bytecode): public domain, with parts under the BSD 2-Clause License; see docutils-COPYING.rst.`,
        "  Source: https://docutils.sourceforge.io/",
        "",
    ].join("\n"));

    const digest = createHash("sha256");
    for (const [name, data] of [...files].sort(([a], [b]) => (a < b ? -1 : 1)))
        digest.update(name).update("\0").update(data);
    const dir = path.join(OUT, digest.digest("hex").slice(0, 12));
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    for (const [name, data] of files)
        fs.writeFileSync(path.join(dir, name), data);
    console.log(`build-rst: Pyodide ${pyodideVersion}, docutils ${version} -> ${path.relative(ROOT, dir)}`);
    for (const name of [...files.keys()].sort())
        console.log(`  ${String(fs.statSync(path.join(dir, name)).size).padStart(9)}  ${name}`);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    await main();
    process.exit(0);
}
