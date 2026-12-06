/* Python docutils in Pyodide: reStructuredText in, HTML fragment out.
 *
 * The converter is scripts/rst2fragment.py, the file that the sync runs, with
 * no change: each document is its stdin, and its stdout is the fragment. The
 * worker (worker.mjs) uses this in the browser; scripts/rst-check.mts uses it
 * in Node.
 */
const GLUE = `
import io, sys
_code = compile(RST2FRAGMENT, "rst2fragment.py", "exec")
def render(rst):
    stdin, stdout, stderr = sys.stdin, sys.stdout, sys.stderr
    # newline=None: the same newline handling as a text mode stdin
    sys.stdin, sys.stdout, sys.stderr = io.StringIO(rst, newline=None), io.StringIO(), io.StringIO()
    try:
        exec(_code, {"__name__": "__main__"})
        return sys.stdout.getvalue()
    finally:
        sys.stdin, sys.stdout, sys.stderr = stdin, stdout, stderr
`;

/**
 * @param {object} parts
 * @param {(options: { indexURL: string }) => Promise<any>} parts.loadPyodide From pyodide.mjs.
 * @param {string} parts.indexURL The directory that scripts/build-rst.mts made.
 * @param {ArrayBuffer | Uint8Array} parts.docutils docutils.zip of that directory.
 * @param {string} parts.script rst2fragment.py of that directory.
 * @returns {Promise<(rst: string) => string>} Throws if the conversion fails.
 */
export async function createConverter({ loadPyodide, indexURL, docutils, script }) {
    const pyodide = await loadPyodide({ indexURL });
    pyodide.unpackArchive(docutils, "zip", { extractDir: String(pyodide.runPython("import site; site.getsitepackages()[0]")) });
    pyodide.globals.set("RST2FRAGMENT", script);
    pyodide.runPython(GLUE);
    const render = pyodide.globals.get("render");
    return (rst) => render(rst);
}
