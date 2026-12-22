import { execFile } from "node:child_process";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile, stat } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { basename, dirname, extname, join, normalize, resolve } from "node:path";
import * as vscode from "vscode";

type Mode = "preview" | "unified" | "split";

interface State {
    t: number;
    name: string;
    base: number;
    ref: string;
    mode: Mode;
}

interface Position {
    name: string;
    index: number;
    fraction: number;
}

const SECTION = "zipreaderLivePreview";
const MODES: Mode[] = ["preview", "unified", "split"];
const TITLE = "zipreader Live Preview";
const SCROLL_DELAY_MS = 40;
const ANCHOR = 0.3;
const FRESH = { "Cache-Control": "no-store" };
const TYPES: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".wasm": "application/wasm",
    ".txt": "text/plain; charset=utf-8",
    ".xml": "application/xml",
    ".ico": "image/x-icon",
    ".webp": "image/webp",
    ".map": "application/json",
};
const PAGE = `<!doctype html><meta charset="utf-8"><title>${TITLE}</title>
<style>
html,body{margin:0;height:100%}
iframe{border:0;width:100%;height:100%;display:block}
#hidden,#before{position:absolute;left:-200vw;top:0;width:100vw;height:100vh;visibility:hidden}
#bar{position:fixed;top:8px;right:12px;z-index:10;display:flex;align-items:center;gap:2px;padding:3px;border-radius:8px;background:rgba(127,127,127,.16);backdrop-filter:blur(8px);font:12px system-ui,sans-serif;color:#888}
#bar button{border:0;border-radius:6px;padding:4px 10px;background:transparent;color:inherit;font:inherit;cursor:pointer}
#bar button[aria-pressed=true]{background:rgba(127,127,127,.32);color:CanvasText}
#count{padding:0 8px}
#count:empty{display:none}
</style>
<iframe id="view"></iframe><iframe id="hidden"></iframe><iframe id="before"></iframe>
<div id="bar"><span id="count"></span></div>
<script src="/__live.js"></script>`;

let server: Server | undefined;
let port = 0;
let panel: vscode.WebviewPanel | undefined;
let draft: vscode.TextDocument | undefined;
let serial = 0;
let baseSerial = 0;
let mode: Mode = "preview";
let ref: string | undefined;
let editTimer: NodeJS.Timeout | undefined;
let scrollTimer: NodeJS.Timeout | undefined;
let lastPosition = "";
const clients = new Set<ServerResponse>();

const setting = <T>(key: string, fallback: T): T => vscode.workspace.getConfiguration(SECTION).get<T>(key, fallback);

const isDraft = (document: vscode.TextDocument | undefined): document is vscode.TextDocument =>
    document !== undefined && document.uri.scheme === "file" && /\.(md|rst)$/i.test(document.fileName);

const baseRef = (): string => ref ?? setting("base", "HEAD");

const state = (): State => ({ t: serial, name: draft ? basename(draft.fileName) : "", base: baseSerial, ref: baseRef(), mode });

function committed(document: vscode.TextDocument): Promise<string | null> {
    return new Promise((done) => {
        execFile("git", ["show", `${baseRef()}:./${basename(document.fileName)}`], { cwd: dirname(document.fileName), maxBuffer: 16 * 1024 * 1024 },
            (error, text) => done(error ? null : text));
    });
}

async function body(request: IncomingMessage): Promise<string> {
    let text = "";
    for await (const chunk of request)
        text += String(chunk);
    return text;
}

function send(event: "change" | "pos", data: State | Position): void {
    for (const client of clients)
        client.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function sendFile(root: string, path: string, response: ServerResponse): Promise<void> {
    let target = normalize(join(root, path));
    if (!target.startsWith(root)) {
        response.writeHead(403).end();
        return;
    }
    try {
        if ((await stat(target)).isDirectory())
            target = join(target, "index.html");
    }
    catch {
        try {
            await stat(`${target}.html`);
            target += ".html";
        }
        catch {
            response.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
            return;
        }
    }
    response.writeHead(200, { "Content-Type": TYPES[extname(target)] ?? "application/octet-stream" }).end(await readFile(target));
}

async function answer(context: vscode.ExtensionContext, root: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
    if (path === "/__live") {
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", ...FRESH }).end(PAGE);
    }
    else if (path === "/__live.js") {
        response.writeHead(200, { "Content-Type": "text/javascript", ...FRESH }).end(await readFile(join(context.extensionPath, "dist", "page.js")));
    }
    else if (path === "/__events") {
        response.writeHead(200, { "Content-Type": "text/event-stream", Connection: "keep-alive", ...FRESH });
        clients.add(response);
        request.on("close", () => clients.delete(response));
        response.write(`event: change\ndata: ${JSON.stringify(state())}\n\n`);
        lastPosition = "";
        scheduleScroll(vscode.window.visibleTextEditors.find((editor) => editor.document === draft));
    }
    else if (path === "/__mode" && request.method === "POST") {
        const wanted = (await body(request)).trim() as Mode;
        if (MODES.includes(wanted))
            setMode(wanted);
        response.writeHead(204).end();
    }
    else if (draft && path === `/__base/${basename(draft.fileName)}`) {
        const text = await committed(draft);
        if (text === null) {
            response.writeHead(404, { "Content-Type": "text/plain", ...FRESH }).end("Not found");
            return;
        }
        const type = /\.rst$/i.test(draft.fileName) ? "text/x-rst" : "text/markdown";
        response.writeHead(200, { "Content-Type": `${type}; charset=utf-8`, ...FRESH }).end(text);
    }
    else if (draft && path === `/__draft/${basename(draft.fileName)}`) {
        const type = /\.rst$/i.test(draft.fileName) ? "text/x-rst" : "text/markdown";
        response.writeHead(200, { "Content-Type": `${type}; charset=utf-8`, ...FRESH }).end(draft.getText());
    }
    else {
        await sendFile(root, path, response);
    }
}

function start(context: vscode.ExtensionContext): Promise<void> {
    if (server)
        return Promise.resolve();
    const root = resolve(setting("site", "") || join(context.extensionPath, "site"));
    const created = createServer((request, response) => {
        answer(context, root, request, response).catch((error: unknown) => {
            if (!response.headersSent)
                response.writeHead(500);
            response.end(String(error));
        });
    });
    server = created;
    return new Promise((done, fail) => {
        created.once("error", fail);
        created.listen(0, "127.0.0.1", () => {
            port = (created.address() as AddressInfo).port;
            done();
        });
    });
}

function setMode(wanted: Mode): void {
    if (wanted !== "preview" && mode === "preview")
        baseSerial++;
    mode = wanted;
    send("change", state());
}

function show(document: vscode.TextDocument | undefined): void {
    if (!isDraft(document) || document === draft)
        return;
    draft = document;
    serial++;
    baseSerial++;
    send("change", state());
}

function locate(document: vscode.TextDocument, line: number): Position {
    const lines = document.getText().split("\n");
    const headings: number[] = [];
    let fenced = false;
    lines.forEach((text, i) => {
        if (/^(```|~~~)/.test(text))
            fenced = !fenced;
        if (!fenced && /^#{1,6}\s/.test(text))
            headings.push(i + 1);
    });
    let index = -1;
    for (let i = 0; i < headings.length && headings[i] <= line; i++)
        index = i;
    const from = index < 0 ? 1 : headings[index];
    const to = index + 1 < headings.length ? headings[index + 1] : lines.length + 1;
    return {
        name: basename(document.fileName),
        index,
        fraction: Math.min(1, Math.max(0, (line - from) / Math.max(1, to - from))),
    };
}

function scheduleScroll(editor: vscode.TextEditor | undefined): void {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
        if (!panel || !editor || !draft || editor.document !== draft)
            return;
        const range = editor.visibleRanges[0];
        if (!range)
            return;
        const line = Math.round(range.start.line + (range.end.line - range.start.line) * ANCHOR) + 1;
        const position = locate(draft, line);
        const key = JSON.stringify(position);
        if (key === lastPosition)
            return;
        lastPosition = key;
        send("pos", position);
    }, SCROLL_DELAY_MS);
}

async function open(context: vscode.ExtensionContext, wanted: Mode): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (editor && isDraft(editor.document)) {
        show(editor.document);
    }
    else if (!draft) {
        void vscode.window.showErrorMessage(`${TITLE}: open a draft .md or .rst file first.`);
        return;
    }
    try {
        await start(context);
    }
    catch (error) {
        void vscode.window.showErrorMessage(`${TITLE}: the local server did not start. ${error instanceof Error ? error.message : String(error)}`);
        return;
    }
    if (wanted !== "preview")
        baseSerial++;
    setMode(wanted);
    if (panel) {
        panel.reveal(vscode.ViewColumn.Beside, true);
        return;
    }
    panel = vscode.window.createWebviewPanel(SECTION, TITLE, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, retainContextWhenHidden: true });
    panel.webview.html = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src http://127.0.0.1:${port}; style-src 'unsafe-inline'">
<style>html,body{margin:0;padding:0;height:100%;overflow:hidden}iframe{border:0;width:100%;height:100vh;display:block;background:#fff}</style>
</head><body><iframe src="http://127.0.0.1:${port}/__live"></iframe></body></html>`;
    panel.onDidDispose(() => {
        panel = undefined;
    });
}

export function activate(context: vscode.ExtensionContext): void {
    context.subscriptions.push(
        vscode.commands.registerCommand(`${SECTION}.open`, () => open(context, "preview")),
        vscode.commands.registerCommand(`${SECTION}.diffUnified`, () => open(context, "unified")),
        vscode.commands.registerCommand(`${SECTION}.diffSplit`, () => open(context, "split")),
        vscode.commands.registerCommand(`${SECTION}.diffBase`, async () => {
            const wanted = await vscode.window.showInputBox({ title: `${TITLE}: compare with`, value: baseRef(), prompt: "A commit, branch or tag" });
            if (!wanted)
                return;
            ref = wanted.trim();
            baseSerial++;
            send("change", state());
        }),
        vscode.workspace.onDidSaveTextDocument((document) => {
            if (document !== draft || mode === "preview")
                return;
            baseSerial++;
            send("change", state());
        }),
        vscode.workspace.onDidChangeTextDocument((event) => {
            if (event.document !== draft || event.contentChanges.length === 0)
                return;
            clearTimeout(editTimer);
            editTimer = setTimeout(() => {
                serial++;
                send("change", state());
            }, setting("delay", 250));
        }),
        vscode.window.onDidChangeTextEditorVisibleRanges((event) => scheduleScroll(event.textEditor)),
        vscode.window.onDidChangeActiveTextEditor((editor) => {
            if (!panel || !editor)
                return;
            show(editor.document);
            lastPosition = "";
            scheduleScroll(editor);
        }),
        { dispose: deactivate },
    );
}

export function deactivate(): void {
    clearTimeout(editTimer);
    clearTimeout(scrollTimer);
    for (const client of clients)
        client.end();
    clients.clear();
    server?.close();
    server = undefined;
}
