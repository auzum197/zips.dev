import http from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Page } from "playwright-core";

const BASE = process.env.BASE ?? "http://localhost:3000";
const SHOTS = process.env.SHOTS;

const DRAFT = `    ZIP: Unassigned
    Title: A draft from a link
    Owners: Ada <ada@example.com>
    Status: Draft
    Category: Consensus
    Created: 2026-12-06
    License: MIT

# Abstract

Text with $x^2$ and raw HTML: <script>window.pwned = 1</script><img src="x" onerror="window.pwned = 1"> <a href="javascript:window.pwned = 1">a link</a>.

<iframe src="javascript:parent.pwned = 1"></iframe>
<svg><script>window.pwned = 1</script></svg>
<form action="https://example.com/"><input name="q"></form>

## Code

\`\`\`rust
fn main() {}
\`\`\`
`;

const cors = { "access-control-allow-origin": "*" };
const server = http.createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (path === "/script.md")
        res.writeHead(200, { ...cors, "content-type": "text/plain; charset=utf-8" }).end(DRAFT);
    else if (path === "/closed.md")
        res.writeHead(200, { "content-type": "text/plain" }).end(DRAFT);
    else if (path === "/page.md")
        res.writeHead(200, { ...cors, "content-type": "text/html" }).end("<!doctype html><title>A page</title>");
    else if (path === "/large.md")
        res.writeHead(200, { ...cors, "content-type": "text/plain" }).end(Buffer.alloc(3 * 1024 * 1024, "a"));
    else if (path === "/stream.md") {
        res.writeHead(200, { ...cors, "content-type": "text/plain" });
        const timer = setInterval(() => res.write(Buffer.alloc(256 * 1024, "a")), 5);
        res.on("close", () => clearInterval(timer));
    }
    else
        res.writeHead(404, cors).end("Not found");
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const files = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const HOSTS: [string, string | RegExp][] = [
    ["https://raw.githubusercontent.com/zcash/zips/main/zips/zip-0231.md", "PREVIEW: ZIP 231 — Memo Bundles"],
    ["https://github.com/zcash/zips/blob/main/zips/zip-0231.md", /^PREVIEW: ./],
    ["https://github.com/zcash/zips/raw/main/zips/zip-0231.md", /^PREVIEW: ./],
    ["https://cdn.jsdelivr.net/gh/zcash/zips@main/zips/zip-0231.md", /^PREVIEW: ./],
    ["https://gist.githubusercontent.com/rxaviers/7360908/raw/gistfile1.md", /^PREVIEW: ./],
    ["https://bitbucket.org/atlassian/aui/raw/master/README.md", /^PREVIEW: ./],
    ["https://gitlab.com/gitlab-org/gitlab/-/raw/master/README.md", "This host does not allow the request."],
    ["https://codeberg.org/forgejo/forgejo/raw/branch/forgejo/README.md", "This host does not allow the request."],
    ["https://raw.githubusercontent.com/zcash/zips/main/zips/no-such-file.md", "File not found."],
    ["https://github.com/zcash/zips/blob/main/zips/zip-0032.rst", "Not a Markdown file."],
    ["https://github.com/zcash/zips/pull/1200", "Not a Markdown file."],
    ["https://no-such-host.invalid/draft.md", "Connection failed."],
    [`${files}/closed.md`, "This host does not allow the request."],
    [`${files}/page.md`, "Not a Markdown file."],
    [`${files}/large.md`, "File too large."],
    [`${files}/stream.md`, "File too large."],
    [`${files}/missing.md`, "File not found."],
];

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = false;
const check = (ok: boolean, what: string, detail = "") => {
    console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail && ` — ${detail}`}`);
    failed ||= !ok;
};
const outcome = async (page: Page): Promise<string> => {
    const title = page.locator("article h1").first();
    const alert = page.locator("main [role=alert]:not(:empty)");
    await title.or(alert.first()).first().waitFor({ timeout: 60_000 });
    return ((await title.count()) ? await title.textContent() : await alert.first().textContent()) ?? "";
};
const address = (url: string) => `${BASE}/preview/draft/?url=${encodeURIComponent(url)}`;
try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const page = await context.newPage();
    page.on("pageerror", (e) => console.log("  [page error]", e.message));

    console.log(`\nAn address with the URL, from ${BASE}`);
    for (const [url, expected] of HOSTS) {
        await page.goto(address(url));
        const got = await outcome(page);
        check(typeof expected === "string" ? got === expected : expected.test(got), url.replace(files, "(local)"), got);
    }

    console.log("\nA file with a script");
    await page.goto(address(`${files}/script.md`));
    check((await outcome(page)) === "PREVIEW: A draft from a link", "the title has the prefix");
    await page.waitForTimeout(500);
    const state = await page.evaluate(() => ({
        unsafe: document.querySelectorAll("article script, article iframe, article form, article [onerror], article [href^='javascript:']").length,
        pwned: (window as unknown as { pwned?: number }).pwned ?? null,
        surface: document.documentElement.classList.contains("surface"),
        math: document.querySelectorAll("article math").length,
        code: document.querySelectorAll("article pre span[style]").length > 0,
    }));
    check(state.unsafe === 0 && state.pwned === null, "no script, frame, form or handler is in the page", JSON.stringify(state));
    check(state.surface, "the page has the preview surface");
    check(state.math > 0 && state.code, "math and code are rendered");
    await page.locator("nav a[href='#code']").first().click();
    check(new URL(page.url()).searchParams.get("url") === `${files}/script.md` && page.url().endsWith("#code"), "a heading link keeps the URL in the address", page.url().replace(files, "(local)"));
    if (SHOTS)
        await page.screenshot({ path: `${SHOTS}/document.png` });

    console.log("\nThe preview page");
    const zone = page.locator("main [aria-busy]");
    {
        const name = "the page";
        const open = async () => {
            await page.goto(`${BASE}/preview/`);
            await zone.waitFor();
            await page.waitForTimeout(300);
        };
        const field = page.getByRole("textbox", { name: "Link to a Markdown file" });
        const copy = (text: string) => page.evaluate((t) => navigator.clipboard.writeText(t), text);
        await open();
        if (SHOTS)
            await page.screenshot({ path: `${SHOTS}/preview.png` });

        await copy("https://github.com/zcash/zips/blob/main/zips/zip-0231.md");
        await page.locator("body").click({ position: { x: 5, y: 5 } });
        await page.keyboard.press("ControlOrMeta+v");
        await page.locator("article h1").first().waitFor({ timeout: 60_000 });
        check(new URL(page.url()).search === "?url=https://github.com/zcash/zips/blob/main/zips/zip-0231.md", `${name}: a link pasted on the page opens the document`, page.url());

        await open();
        await page.getByRole("button", { name: "paste a link" }).click();
        await field.fill(`${files}/missing.md`);
        await field.press("Enter");
        check((await outcome(page)) === "File not found.", `${name}: a refused link shows the message`);
        check((await field.inputValue()) === `${files}/missing.md` && (await field.evaluate((el) => el === document.activeElement)), `${name}: the field keeps the link and the focus`);
        if (SHOTS)
            await page.screenshot({ path: `${SHOTS}/preview-refused.png` });
        await copy(`${files}/script.md`);
        await page.keyboard.press("ControlOrMeta+v");
        await page.locator("article h1").first().waitFor({ timeout: 60_000 });
        check(new URL(page.url()).searchParams.get("url") === `${files}/script.md`, `${name}: a link pasted in the field opens the document`);
        await page.goBack();
        await zone.waitFor();
    }

    await page.goto(`${BASE}/preview/`);
    await zone.waitFor();
    await page.evaluate(() => navigator.clipboard.writeText("# Pasted text\n\nSee https://example.com/draft.md"));
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("ControlOrMeta+v");
    await page.locator("article h1").first().waitFor({ timeout: 60_000 });
    check(new URL(page.url()).searchParams.has("d"), "pasted Markdown is a local draft, as before");
}
finally {
    await browser.close();
    server.close();
}
process.exit(failed ? 1 : 0);
