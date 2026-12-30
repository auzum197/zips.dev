import { execFile } from "node:child_process";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile, stat } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { basename, dirname, extname, join, normalize, resolve } from "node:path";
import * as vscode from "vscode";
import { hasTextDiff, labelForDiffUri } from "./diff-state";

type Mode = "preview" | "unified" | "split";

interface State {
    t: number;
    name: string;
    base: number;
    ref: string;
    mode: Mode;
    hasDiff: boolean;
}

interface Position {
    name: string;
    index: number;
    fraction: number;
}

interface GitCache {
    key: string;
    inGit: boolean;
    baseText: string | null;
    tracked: boolean;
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
:root{--ui-bg:rgba(248,248,248,.94);--ui-border:rgba(0,0,0,.12);--ui-fg:#1f2328;--ui-muted:#59636e;--ui-hover:rgba(0,0,0,.07);--ui-active:rgba(0,0,0,.13);--ui-shadow:0 6px 20px rgba(0,0,0,.14)}
:root.dark{--ui-bg:rgba(30,30,30,.94);--ui-border:rgba(255,255,255,.14);--ui-fg:#e6edf3;--ui-muted:#8b949e;--ui-hover:rgba(255,255,255,.09);--ui-active:rgba(255,255,255,.18);--ui-shadow:0 8px 24px rgba(0,0,0,.45)}
html,body{margin:0;height:100%}
iframe{border:0;width:100%;height:100%;display:block}
#hidden,#before{position:absolute;left:-200vw;top:0;width:100vw;height:100vh;visibility:hidden}
#controls{position:fixed;top:8px;right:12px;z-index:10;display:flex;flex-direction:column;align-items:flex-end;gap:6px;pointer-events:none}
#bar,#find{pointer-events:auto;display:flex;align-items:center;gap:2px;padding:3px;border-radius:8px;border:1px solid var(--ui-border);background:var(--ui-bg);backdrop-filter:blur(10px);box-shadow:var(--ui-shadow);font:12px system-ui,sans-serif;color:var(--ui-muted)}
#bar[hidden],#find[hidden],#menu[hidden]{display:none!important}
#bar button,#find button{border:0;border-radius:6px;padding:4px 8px;background:transparent;color:inherit;font:inherit;cursor:pointer;line-height:1.2}
#bar button{padding:4px 10px}
#bar button:hover,#find button:hover{background:var(--ui-hover);color:var(--ui-fg)}
#bar button[aria-pressed=true],#find button[aria-pressed=true]{background:var(--ui-active);color:var(--ui-fg)}
#count,#find-count{padding:0 6px;white-space:nowrap}
#count:empty,#find-count:empty{display:none}
#find-input{width:190px;border:0;outline:none;background:transparent;color:var(--ui-fg);font:inherit;padding:4px 6px}
#find-input::placeholder{color:var(--ui-muted)}
#find-input::-webkit-search-cancel-button{display:none}
#menu{position:fixed;z-index:20;min-width:168px;padding:4px;border-radius:8px;border:1px solid var(--ui-border);background:var(--ui-bg);backdrop-filter:blur(12px);box-shadow:var(--ui-shadow);font:12px system-ui,sans-serif;color:var(--ui-fg);display:flex;flex-direction:column;gap:2px}
#menu button{border:0;border-radius:5px;padding:6px 10px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:16px}
#menu button:hover:not(:disabled){background:var(--ui-hover)}
#menu button:disabled{color:var(--ui-muted);opacity:.5;cursor:default}
#menu .key{color:var(--ui-muted);font-size:11px}
#menu hr{border:0;border-top:1px solid var(--ui-border);margin:3px 4px}
</style>
<iframe id="view" allow="clipboard-read; clipboard-write"></iframe><iframe id="hidden"></iframe><iframe id="before"></iframe>
<div id="controls">
<div id="bar" hidden><span id="count"></span></div>
<div id="find" hidden>
<input id="find-input" type="search" placeholder="Find" aria-label="Find" spellcheck="false">
<span id="find-count"></span>
<button id="find-case" type="button" aria-pressed="false" title="Match case">Aa</button>
<button id="find-prev" type="button" title="Previous match">&#8593;</button>
<button id="find-next" type="button" title="Next match">&#8595;</button>
<button id="find-close" type="button" title="Close">&#215;</button>
</div>
</div>
<div id="menu" role="menu" hidden></div>
<script src="/__live.js"></script>`;

let server: Server | undefined;
let port = 0;
let panel: vscode.WebviewPanel | undefined;
let draft: vscode.TextDocument | undefined;
let diffOriginal: vscode.Uri | undefined;
let diffRefLabel = "";
let serial = 0;
let baseSerial = 0;
let mode: Mode = "preview";
let ref: string | undefined;
let hasDiff = false;
let inGit = false;
let contextHasDiff: boolean | undefined;
let contextInGit: boolean | undefined;
let gitCache: GitCache | undefined;
let syncToken = 0;
let editTimer: NodeJS.Timeout | undefined;
let scrollTimer: NodeJS.Timeout | undefined;
let lastPosition = "";
const clients = new Set<ServerResponse>();

const isDirectLoopback = (request: IncomingMessage): boolean =>
    (request.socket.remoteAddress === "127.0.0.1" || request.socket.remoteAddress === "::1")
    && !request.headers["x-forwarded-for"]
    && !request.headers["x-forwarded-host"];

const hasLiveView = (): boolean => panel !== undefined || clients.size > 0;

const setting = <T>(key: string, fallback: T): T => vscode.workspace.getConfiguration(SECTION).get<T>(key, fallback);

const isDraftPath = (path: string): boolean => /\.(md|rst)$/i.test(path);

const isDraftFile = (document: vscode.TextDocument | undefined): document is vscode.TextDocument =>
    document !== undefined && document.uri.scheme === "file" && isDraftPath(document.fileName);

const draftName = (document: vscode.TextDocument): string => basename(document.uri.path) || basename(document.fileName);

const baseRef = (): string => ref ?? setting("base", "HEAD");

const currentRef = (): string => (diffOriginal ? diffRefLabel : baseRef());

const state = (): State => ({
    t: serial,
    name: draft ? draftName(draft) : "",
    base: baseSerial,
    ref: currentRef(),
    mode: hasDiff ? mode : "preview",
    hasDiff,
});

function setContexts(nextHasDiff: boolean, nextInGit: boolean): void {
    if (contextHasDiff !== nextHasDiff) {
        contextHasDiff = nextHasDiff;
        void vscode.commands.executeCommand("setContext", `${SECTION}.hasDiff`, nextHasDiff);
    }
    if (contextInGit !== nextInGit) {
        contextInGit = nextInGit;
        void vscode.commands.executeCommand("setContext", `${SECTION}.inGit`, nextInGit);
    }
}

function gitExec(args: string[], cwd: string): Promise<string | null> {
    return new Promise((done) => {
        execFile("git", args, { cwd, maxBuffer: 16 * 1024 * 1024 }, (error, text) => done(error ? null : text));
    });
}

async function readGitState(document: vscode.TextDocument, force: boolean): Promise<GitCache> {
    const key = `${document.fileName}\0${baseRef()}`;
    if (!force && gitCache?.key === key)
        return gitCache;
    const dir = dirname(document.fileName);
    const inside = (await gitExec(["rev-parse", "--is-inside-work-tree"], dir))?.trim() === "true";
    if (!inside) {
        gitCache = { key, inGit: false, baseText: null, tracked: false };
        return gitCache;
    }
    const name = basename(document.fileName);
    const baseText = await gitExec(["show", `${baseRef()}:./${name}`], dir);
    const tracked = baseText !== null || (await gitExec(["ls-files", "--error-unmatch", "--", name], dir)) !== null;
    gitCache = { key, inGit: true, baseText, tracked };
    return gitCache;
}

async function openUriDocument(uri: vscode.Uri): Promise<vscode.TextDocument | undefined> {
    const existing = vscode.workspace.textDocuments.find((doc) => doc.uri.toString() === uri.toString());
    if (existing)
        return existing;
    try {
        return await vscode.workspace.openTextDocument(uri);
    }
    catch {
        return undefined;
    }
}

async function readBaseText(): Promise<string | null> {
    if (!draft)
        return null;
    if (diffOriginal) {
        const doc = await openUriDocument(diffOriginal);
        const text = doc?.getText() ?? null;
        return text && text.trim().length > 0 ? text : null;
    }
    if (draft.uri.scheme !== "file")
        return null;
    const info = await readGitState(draft, true);
    return info.baseText && info.baseText.trim().length > 0 ? info.baseText : null;
}

async function body(request: IncomingMessage): Promise<string> {
    let text = "";
    for await (const chunk of request)
        text += String(chunk);
    return text;
}

function send(event: "change" | "pos" | "find", data: State | Position | Record<string, never>): void {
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
    else if (path === "/__copy" && request.method === "POST") {
        if (!isDirectLoopback(request)) {
            response.writeHead(403).end();
            return;
        }
        const text = await body(request);
        if (text)
            await vscode.env.clipboard.writeText(text);
        response.writeHead(204).end();
    }
    else if (path === "/__open" && request.method === "POST") {
        if (!isDirectLoopback(request)) {
            response.writeHead(403).end();
            return;
        }
        const href = (await body(request)).trim();
        if (/^https?:\/\//i.test(href))
            await vscode.env.openExternal(vscode.Uri.parse(href));
        response.writeHead(204).end();
    }
    else if (draft && path === `/__base/${draftName(draft)}`) {
        const text = await readBaseText();
        if (text === null) {
            response.writeHead(404, { "Content-Type": "text/plain", ...FRESH }).end("Not found");
            return;
        }
        const type = /\.rst$/i.test(draftName(draft)) ? "text/x-rst" : "text/markdown";
        response.writeHead(200, { "Content-Type": `${type}; charset=utf-8`, ...FRESH }).end(text);
    }
    else if (draft && path === `/__draft/${draftName(draft)}`) {
        const type = /\.rst$/i.test(draftName(draft)) ? "text/x-rst" : "text/markdown";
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
    const wantedPort = Math.max(0, Math.min(65535, Math.floor(setting("port", 0))));
    const created = createServer((request, response) => {
        answer(context, root, request, response).catch((error: unknown) => {
            if (!response.headersSent)
                response.writeHead(500);
            response.end(String(error));
        });
    });
    server = created;
    return new Promise((done, fail) => {
        created.once("error", (error) => {
            if (server === created)
                server = undefined;
            fail(error);
        });
        created.listen(wantedPort, "127.0.0.1", () => {
            port = (created.address() as AddressInfo).port;
            done();
        });
    });
}

function setMode(wanted: Mode): void {
    const next: Mode = hasDiff ? wanted : "preview";
    if (next !== "preview" && mode === "preview")
        baseSerial++;
    mode = next;
    send("change", state());
}

async function syncTarget(forceGit: boolean, bind: boolean): Promise<void> {
    if (panel?.active)
        return;
    const token = ++syncToken;
    const activeTab = vscode.window.tabGroups.activeTabGroup.activeTab;

    if (activeTab?.input instanceof vscode.TabInputTextDiff) {
        const { original, modified } = activeTab.input;
        if (!isDraftPath(modified.path) && !isDraftPath(original.path)) {
            setContexts(false, false);
            return;
        }
        const targetDoc = (await openUriDocument(modified)) ?? (await openUriDocument(original));
        if (token !== syncToken || !targetDoc)
            return;
        const nextLabel = labelForDiffUri(original, baseRef());
        const nextInGit = targetDoc.uri.scheme === "file"
            ? (await readGitState(targetDoc, forceGit)).inGit
            : false;
        if (token !== syncToken)
            return;
        setContexts(true, nextInGit);
        if (!bind)
            return;
        const changed = draft !== targetDoc
            || diffOriginal?.toString() !== original.toString()
            || diffRefLabel !== nextLabel
            || !hasDiff;
        draft = targetDoc;
        diffOriginal = original;
        diffRefLabel = nextLabel;
        hasDiff = true;
        inGit = nextInGit;
        if (changed) {
            serial++;
            baseSerial++;
            send("change", state());
        }
        return;
    }

    const editor = vscode.window.activeTextEditor;
    if (editor && isDraftFile(editor.document)) {
        const doc = editor.document;
        const info = await readGitState(doc, forceGit);
        if (token !== syncToken)
            return;
        const nextHasDiff = info.inGit && hasTextDiff(doc.getText(), info.baseText, info.tracked);
        setContexts(nextHasDiff, info.inGit);
        if (!bind)
            return;
        const sourceChanged = draft !== doc || diffOriginal !== undefined;
        const diffChanged = hasDiff !== nextHasDiff;
        draft = doc;
        diffOriginal = undefined;
        diffRefLabel = "";
        hasDiff = nextHasDiff;
        inGit = info.inGit;
        if (!hasDiff && mode !== "preview")
            mode = "preview";
        if (sourceChanged || diffChanged || (forceGit && hasDiff)) {
            if (sourceChanged)
                serial++;
            baseSerial++;
            send("change", state());
        }
        return;
    }

    setContexts(false, false);
}

function refreshActiveDiffInMemory(document: vscode.TextDocument): void {
    if (diffOriginal && document.uri.toString() === diffOriginal.toString()) {
        baseSerial++;
        send("change", state());
        return;
    }
    if (document.uri.scheme !== "file" || !isDraftPath(document.fileName))
        return;
    const key = `${document.fileName}\0${baseRef()}`;
    if (gitCache?.key !== key)
        return;
    const nextHasDiff = gitCache.inGit && hasTextDiff(document.getText(), gitCache.baseText, gitCache.tracked);
    if (document === draft && !diffOriginal) {
        hasDiff = nextHasDiff;
        if (!hasDiff && mode !== "preview")
            mode = "preview";
    }
    if (vscode.window.activeTextEditor?.document === document || (panel?.active && document === draft))
        setContexts(nextHasDiff, gitCache.inGit);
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
        name: draftName(document),
        index,
        fraction: Math.min(1, Math.max(0, (line - from) / Math.max(1, to - from))),
    };
}

function scheduleScroll(editor: vscode.TextEditor | undefined): void {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
        if (!hasLiveView() || !editor || !draft || editor.document !== draft)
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

async function prepareView(context: vscode.ExtensionContext, wanted: Mode | "auto"): Promise<boolean> {
    await syncTarget(true, true);
    if (!draft) {
        void vscode.window.showErrorMessage(`${TITLE}: open a draft .md or .rst file first.`);
        return false;
    }
    try {
        await start(context);
    }
    catch (error) {
        void vscode.window.showErrorMessage(`${TITLE}: the local server did not start. ${error instanceof Error ? error.message : String(error)}`);
        return false;
    }
    const targetMode: Mode = wanted === "auto"
        ? (diffOriginal ? "unified" : "preview")
        : wanted;
    if (targetMode !== "preview" && hasDiff)
        baseSerial++;
    setMode(targetMode);
    return true;
}

async function open(context: vscode.ExtensionContext, wanted: Mode | "auto"): Promise<void> {
    if (!(await prepareView(context, wanted)))
        return;
    if (panel) {
        panel.reveal(vscode.ViewColumn.Beside, true);
        return;
    }
    panel = vscode.window.createWebviewPanel(SECTION, TITLE, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, retainContextWhenHidden: true });
    panel.webview.html = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src http://127.0.0.1:${port}; style-src 'unsafe-inline'">
<style>html,body{margin:0;padding:0;height:100%;overflow:hidden}iframe{border:0;width:100%;height:100vh;display:block;background:#fff}</style>
</head><body><iframe src="http://127.0.0.1:${port}/__live" allow="clipboard-read; clipboard-write"></iframe></body></html>`;
    panel.onDidChangeViewState(() => {
        if (panel?.active)
            setContexts(hasDiff, inGit);
        else
            void syncTarget(false, hasLiveView());
    });
    panel.onDidDispose(() => {
        panel = undefined;
        void syncTarget(false, hasLiveView());
    });
}

async function openInBrowser(context: vscode.ExtensionContext): Promise<void> {
    if (!(await prepareView(context, "auto")))
        return;
    await vscode.env.openExternal(vscode.Uri.parse(`http://127.0.0.1:${port}/__live`));
}

export function activate(context: vscode.ExtensionContext): void {
    void syncTarget(false, false);
    context.subscriptions.push(
        vscode.commands.registerCommand(`${SECTION}.open`, () => open(context, "auto")),
        vscode.commands.registerCommand(`${SECTION}.openInBrowser`, () => openInBrowser(context)),
        vscode.commands.registerCommand(`${SECTION}.diffUnified`, () => open(context, "unified")),
        vscode.commands.registerCommand(`${SECTION}.diffSplit`, () => open(context, "split")),
        vscode.commands.registerCommand(`${SECTION}.find`, () => {
            if (panel)
                send("find", {});
        }),
        vscode.commands.registerCommand(`${SECTION}.diffBase`, async () => {
            const wanted = await vscode.window.showInputBox({ title: `${TITLE}: compare with`, value: baseRef(), prompt: "A commit, branch or tag" });
            if (!wanted)
                return;
            ref = wanted.trim();
            gitCache = undefined;
            diffOriginal = undefined;
            diffRefLabel = "";
            if (hasLiveView() && draft && isDraftFile(draft)) {
                const info = await readGitState(draft, true);
                hasDiff = info.inGit && hasTextDiff(draft.getText(), info.baseText, info.tracked);
                inGit = info.inGit;
                if (!hasDiff && mode !== "preview")
                    mode = "preview";
                setContexts(hasDiff, inGit);
                baseSerial++;
                send("change", state());
            }
            else {
                await syncTarget(true, hasLiveView());
            }
        }),
        vscode.workspace.onDidChangeConfiguration((event) => {
            if (!event.affectsConfiguration(SECTION))
                return;
            gitCache = undefined;
            void syncTarget(true, hasLiveView());
        }),
        vscode.workspace.onDidSaveTextDocument((document) => {
            if (document !== draft && vscode.window.activeTextEditor?.document !== document)
                return;
            gitCache = undefined;
            void syncTarget(true, hasLiveView());
        }),
        vscode.workspace.onDidChangeTextDocument((event) => {
            if (event.contentChanges.length === 0)
                return;
            const watching = event.document === draft
                || (diffOriginal !== undefined && event.document.uri.toString() === diffOriginal.toString())
                || vscode.window.activeTextEditor?.document === event.document;
            if (!watching)
                return;
            clearTimeout(editTimer);
            editTimer = setTimeout(() => {
                refreshActiveDiffInMemory(event.document);
                if (hasLiveView() && event.document === draft) {
                    serial++;
                    send("change", state());
                }
            }, setting("delay", 250));
        }),
        vscode.window.onDidChangeTextEditorVisibleRanges((event) => scheduleScroll(event.textEditor)),
        vscode.window.onDidChangeActiveTextEditor((editor) => {
            void syncTarget(false, hasLiveView());
            if (hasLiveView() && editor) {
                lastPosition = "";
                scheduleScroll(editor);
            }
        }),
        vscode.window.tabGroups.onDidChangeTabs(() => {
            void syncTarget(false, hasLiveView());
        }),
        vscode.window.tabGroups.onDidChangeTabGroups(() => {
            void syncTarget(false, hasLiveView());
        }),
        vscode.window.onDidChangeWindowState((windowState) => {
            if (windowState.focused) {
                gitCache = undefined;
                void syncTarget(true, hasLiveView());
            }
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
