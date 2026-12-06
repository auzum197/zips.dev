/* The worker of src/lib/rst.ts. It loads Pyodide and docutils from its own
 * directory when the page starts it, and converts one document for each
 * message: { id, rst } in, { id, html } or { id, error } out. It sends
 * { ready: true } when the converter is loaded. An error with `broken` means
 * that the converter did not load: this worker cannot convert. */
import { createConverter } from "./convert.mjs";
import { loadPyodide } from "./pyodide.mjs";

const base = new URL("./", import.meta.url).href;
const get = async (name) => {
    const response = await fetch(base + name);
    if (!response.ok)
        throw new Error(`${name}: ${response.status}`);
    return response;
};
const converter = (async () => {
    const [docutils, script] = await Promise.all([get("docutils.zip").then((r) => r.arrayBuffer()), get("rst2fragment.py").then((r) => r.text())]);
    return createConverter({ loadPyodide, indexURL: base, docutils, script });
})();

converter.then(() => self.postMessage({ ready: true }), () => { });

const message = (e) => String(e?.message ?? e).slice(-400);
self.onmessage = async ({ data }) => {
    let convert;
    try {
        convert = await converter;
    }
    catch (e) {
        self.postMessage({ id: data.id, error: message(e), broken: true });
        return;
    }
    try {
        self.postMessage({ id: data.id, html: convert(data.rst) });
    }
    catch (e) {
        self.postMessage({ id: data.id, error: message(e) });
    }
};
