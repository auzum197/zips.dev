const vscode = require("vscode");
const http = require("http");
const fs = require("fs/promises");
const path = require("path");

const setting = (key, fallback) => vscode.workspace.getConfiguration("zipreaderLivePreview").get(key, fallback);
const isDraft = (doc) => doc && doc.uri.scheme === "file" && /\.(md|rst)$/i.test(doc.fileName);
const types = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
    ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff",
    ".wasm": "application/wasm", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".ico": "image/x-icon",
    ".webp": "image/webp", ".map": "application/json",
};
const fresh = { "Cache-Control": "no-store" };

let server, port = 0, panel, doc, serial = 0, editTimer, scrollTimer, lastPos = "";
const clients = new Set();
const send = (event, data) => { for (const res of clients) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
const state = () => ({ t: serial, name: doc ? path.basename(doc.fileName) : "" });

const PAGE = `<!doctype html><meta charset="utf-8"><title>zipreader Live Preview</title>
<style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}#h{position:absolute;left:-200vw;top:0;width:100vw;height:100vh;visibility:hidden}</style>
<iframe id="v"></iframe><iframe id="h"></iframe>
<script>
const v = document.getElementById("v"), h = document.getElementById("h");
const address = (s) => "/preview/draft/?url=" + encodeURIComponent(location.origin + "/__draft/" + encodeURIComponent(s.name) + "?t=" + s.t);
const CSS = "#site-header,#page>footer,main>div.fixed{display:none!important}main{padding-top:0!important}html{scroll-behavior:auto!important}";
const prose = (f) => f.contentDocument && f.contentDocument.querySelector("article .prose");
const scroller = () => v.contentDocument.scrollingElement || v.contentDocument.documentElement;
function clean() {
    const d = v.contentDocument;
    if (!d || !d.head || d.getElementById("zk-live")) return;
    const s = d.createElement("style"); s.id = "zk-live"; s.textContent = CSS; d.head.appendChild(s);
}
v.addEventListener("load", clean);
setInterval(clean, 300);
function rendered(frame) {
    return new Promise((done, fail) => {
        let before = "", calm = 0, tries = 0;
        const timer = setInterval(() => {
            const p = prose(frame), now = p ? p.innerHTML : "";
            calm = now && now === before ? calm + 1 : 0;
            before = now;
            if (calm >= 2) { clearInterval(timer); done(p); }
            else if (++tries > 300) { clearInterval(timer); fail(new Error("no render")); }
        }, 50);
    });
}
function morph(target, source) {
    const d = target.ownerDocument, a = [...target.children], b = [...source.children];
    let start = 0;
    while (start < a.length && start < b.length && a[start].outerHTML === b[start].outerHTML) start++;
    let endA = a.length - 1, endB = b.length - 1;
    while (endA >= start && endB >= start && a[endA].outerHTML === b[endB].outerHTML) { endA--; endB--; }
    if (start > endA && start > endB) return;
    const next = b.slice(start, endB + 1).map((n) => d.importNode(n, true)), anchor = a[endA + 1] || null;
    for (let i = start; i <= endA; i++) a[i].remove();
    for (const n of next) target.insertBefore(n, anchor);
}
let running = false, again = null, shown = "", pending = null;
async function update(s) {
    if (!s.name) return;
    if (running) { again = s; return; }
    running = true;
    try {
        if (s.name !== shown || !prose(v)) { shown = s.name; v.src = address(s); await rendered(v).catch(() => {}); if (pending) goto(pending); return; }
        h.src = address(s);
        const next = await rendered(h);
        const head = v.contentDocument.querySelector("article > header"), headNext = h.contentDocument.querySelector("article > header");
        if (head && headNext && head.children.length === headNext.children.length)
            [...head.children].forEach((part, i) => {
                const other = headNext.children[i];
                if (!part.querySelector("button") && part.tagName !== "BUTTON" && part.outerHTML !== other.outerHTML)
                    part.replaceWith(v.contentDocument.importNode(other, true));
            });
        const kept = scroller().scrollTop;
        morph(prose(v), next);
        scroller().scrollTop = kept;
        if (pending) goto(pending);
    } catch (e) { console.warn(e); }
    finally {
        running = false;
        if (again) { const n = again; again = null; update(n); }
    }
}
function goto(pos) {
    pending = pos;
    const p = prose(v);
    if (!p || pos.name !== shown) return;
    const heads = [...p.querySelectorAll("h1,h2,h3,h4,h5,h6")], s = scroller(), base = s.scrollTop;
    const top = (el) => el.getBoundingClientRect().top + base;
    const from = pos.index < 0 ? top(p) : heads[pos.index] ? top(heads[pos.index]) : null;
    if (from === null) return;
    const to = heads[pos.index + 1] ? top(heads[pos.index + 1]) : top(p) + p.offsetHeight;
    s.scrollTop = from + pos.fraction * (to - from) - v.contentWindow.innerHeight * 0.3;
}
const events = new EventSource("/__events");
events.addEventListener("change", (e) => update(JSON.parse(e.data)));
events.addEventListener("pos", (e) => goto(JSON.parse(e.data)));
</script>`;

function siteRoot(context) {
    return path.resolve(setting("site", "") || path.join(context.extensionPath, "site"));
}

async function sendStatic(root, urlPath, res) {
    let target = path.normalize(path.join(root, urlPath));
    if (!target.startsWith(root)) return res.writeHead(403).end();
    try {
        if ((await fs.stat(target)).isDirectory()) target = path.join(target, "index.html");
    } catch {
        try { await fs.stat(target + ".html"); target += ".html"; }
        catch { return res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" }).end(await fs.readFile(path.join(root, "404.html")).catch(() => "not found")); }
    }
    res.writeHead(200, { "Content-Type": types[path.extname(target)] || "application/octet-stream" }).end(await fs.readFile(target));
}

function start(context) {
    if (server) return Promise.resolve();
    const root = siteRoot(context);
    server = http.createServer(async (req, res) => {
        const urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
        try {
            if (urlPath === "/__live") res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", ...fresh }).end(PAGE);
            else if (urlPath === "/__events") {
                res.writeHead(200, { "Content-Type": "text/event-stream", Connection: "keep-alive", ...fresh });
                clients.add(res);
                req.on("close", () => clients.delete(res));
                res.write(`event: change\ndata: ${JSON.stringify(state())}\n\n`);
                lastPos = "";
                if (doc) scheduleScroll(vscode.window.visibleTextEditors.find((e) => e.document === doc));
            } else if (doc && urlPath === "/__draft/" + path.basename(doc.fileName))
                res.writeHead(200, { "Content-Type": (/\.rst$/i.test(doc.fileName) ? "text/x-rst" : "text/markdown") + "; charset=utf-8", ...fresh }).end(doc.getText());
            else await sendStatic(root, urlPath, res);
        } catch (e) {
            res.writeHead(500).end(String(e));
        }
    });
    return new Promise((done, fail) => {
        server.once("error", fail);
        server.listen(0, "127.0.0.1", () => { port = server.address().port; done(); });
    });
}

function setDoc(next) {
    if (!isDraft(next) || next === doc) return;
    doc = next;
    serial++;
    send("change", state());
}

function locate(line) {
    const lines = doc.getText().split("\n"), heads = [];
    let fence = false;
    lines.forEach((text, i) => {
        if (/^(```|~~~)/.test(text)) fence = !fence;
        if (!fence && /^#{1,6}\s/.test(text)) heads.push(i + 1);
    });
    let index = -1;
    for (let i = 0; i < heads.length && heads[i] <= line; i++) index = i;
    const from = index < 0 ? 1 : heads[index], to = index + 1 < heads.length ? heads[index + 1] : lines.length + 1;
    return { name: path.basename(doc.fileName), index, fraction: Math.min(1, Math.max(0, (line - from) / Math.max(1, to - from))) };
}

function scheduleScroll(editor) {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
        if (!panel || !editor || editor.document !== doc) return;
        const range = editor.visibleRanges[0];
        if (!range) return;
        const pos = locate(Math.round(range.start.line + (range.end.line - range.start.line) * 0.3) + 1);
        const key = JSON.stringify(pos);
        if (key === lastPos) return;
        lastPos = key;
        send("pos", pos);
    }, 40);
}

async function open(context) {
    const editor = vscode.window.activeTextEditor;
    if (!editor || !isDraft(editor.document)) {
        if (!doc) { vscode.window.showErrorMessage("zipreader Live Preview: open a draft .md or .rst file first."); return; }
    } else setDoc(editor.document);
    try { await start(context); }
    catch (e) { vscode.window.showErrorMessage("zipreader Live Preview: cannot start the local server. " + e.message); return; }
    if (panel) { panel.reveal(vscode.ViewColumn.Beside, true); return; }
    panel = vscode.window.createWebviewPanel("zipreaderLivePreview", "zipreader Live Preview", { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, retainContextWhenHidden: true });
    panel.webview.html = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src http://127.0.0.1:${port}; style-src 'unsafe-inline'">
<style>html,body{margin:0;padding:0;height:100%;overflow:hidden}iframe{border:0;width:100%;height:100vh;display:block;background:#fff}</style>
</head><body><iframe src="http://127.0.0.1:${port}/__live"></iframe></body></html>`;
    panel.onDidDispose(() => { panel = undefined; });
}

exports.activate = (context) => {
    context.subscriptions.push(
        vscode.commands.registerCommand("zipreaderLivePreview.open", () => open(context)),
        vscode.workspace.onDidChangeTextDocument((e) => {
            if (e.document !== doc || !e.contentChanges.length) return;
            clearTimeout(editTimer);
            editTimer = setTimeout(() => { serial++; send("change", state()); }, setting("delay", 250));
        }),
        vscode.window.onDidChangeTextEditorVisibleRanges((e) => scheduleScroll(e.textEditor)),
        vscode.window.onDidChangeActiveTextEditor((editor) => {
            if (!panel || !editor) return;
            setDoc(editor.document);
            lastPos = "";
            scheduleScroll(editor);
        }),
        { dispose: () => exports.deactivate() },
    );
};
exports.deactivate = () => {
    clearTimeout(editTimer); clearTimeout(scrollTimer);
    for (const res of clients) res.end();
    clients.clear();
    if (server) { server.close(); server = undefined; }
};
