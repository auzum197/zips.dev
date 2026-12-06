/* The reStructuredText converter of `render.ts` for the browser: Python
 * docutils in Pyodide, in a worker. `scripts/build-rst.mts` builds the worker
 * and its files into public/rst/; the sync uses the same docutils version and
 * the same `rst2fragment.py`, so a draft gets the page that the sync makes.
 *
 * The worker starts when the first document comes, and stays. It downloads
 * about 9 MB the first time.
 */
import { RenderError, type RstRenderer } from "./render";

/** The address of the worker; empty if public/rst/ is not built. */
const RST_WORKER = process.env.NEXT_PUBLIC_RST_WORKER ?? "";
/** The time for the first answer, which includes the download. */
const LOAD_MS = 180_000;
/** The time for an answer when the converter is loaded. */
const CONVERT_MS = 30_000;

interface Answer {
    id?: number;
    html?: string;
    error?: string;
    broken?: boolean;
    ready?: boolean;
}
interface Call {
    resolve(html: string): void;
    reject(error: RenderError): void;
    timer: ReturnType<typeof setTimeout>;
}

let worker: Worker | undefined;
let ready = false;
let next = 0;
const calls = new Map<number, Call>();

/** Stops the worker; the calls that wait fail. The next document starts a new worker. */
function stop(reason: string): void {
    worker?.terminate();
    worker = undefined;
    ready = false;
    for (const call of calls.values()) {
        clearTimeout(call.timer);
        call.reject(new RenderError(reason));
    }
    calls.clear();
}

function start(): Worker {
    const started = new Worker(RST_WORKER, { type: "module" });
    started.onmessage = ({ data }: MessageEvent<Answer>) => {
        if (data.ready)
            ready = true;
        const call = data.id === undefined ? undefined : calls.get(data.id);
        if (!call || data.id === undefined)
            return;
        calls.delete(data.id);
        clearTimeout(call.timer);
        if (data.html !== undefined)
            call.resolve(data.html);
        else
            call.reject(new RenderError(data.error ?? "the conversion failed"));
        if (data.broken)
            stop("the reStructuredText converter did not load");
    };
    started.onerror = () => stop("the reStructuredText converter did not load");
    return started;
}

export const browserRst: RstRenderer = (rst) => new Promise<string>((resolve, reject) => {
    if (!RST_WORKER) {
        reject(new RenderError("the reStructuredText converter is not built"));
        return;
    }
    worker ??= start();
    const id = next++;
    const timer = setTimeout(() => stop("the reStructuredText converter did not answer"), ready ? CONVERT_MS : LOAD_MS);
    calls.set(id, { resolve, reject, timer });
    worker.postMessage({ id, rst });
});
