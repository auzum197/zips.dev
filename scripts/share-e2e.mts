import assert from "node:assert/strict";
import path from "node:path";
import { chromium, firefox, webkit, type BrowserContext, type Page } from "playwright-core";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const shots = process.env.SHOTS;
const step = (text: string) => console.log(`- ${text}`);

const DRAFT = `    ZIP: Unassigned
    Title: A shared draft
    Owners: Ada <ada@example.com>
    Status: Draft
    Category: Consensus
    Created: 2026-12-05
    License: MIT

# Abstract

Text with $x^2$ and raw HTML: <script>window.pwned = 1</script><img src="x" onerror="window.pwned = 1"> <a href="javascript:window.pwned = 1">a link</a>.

<form action="https://example.com/"><input name="q"></form>

## Code

\`\`\`rust
fn main() {}
\`\`\`
`;
const file = (name: string, text: string) => ({ name, mimeType: "text/markdown", buffer: Buffer.from(text) });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const receiverBrowser = process.env.RECEIVER === "webkit" ? await webkit.launch() : process.env.RECEIVER === "firefox" ? await firefox.launch() : browser;
let failed = false;
try {
    const iroh = (page: Page) => {
        const seen: string[] = [];
        page.on("request", (r) => {
            if (r.url().includes("/iroh/"))
                seen.push(r.url());
        });
        page.on("pageerror", (e) => console.log("  [page error]", e.message));
        if (process.env.DEBUG)
            page.on("console", (m) => m.type() === "error" && console.log("  [console]", m.text().slice(0, 400)));
        return seen;
    };
    const view = async (page: Page) => {
        await page.locator("article .prose").waitFor({ timeout: 90_000 });
        await page.waitForTimeout(600);
        return page.evaluate(() => ({
            title: document.querySelector("article h1")?.textContent,
            text: document.querySelector("article .prose")?.innerHTML,
            panel: document.querySelector("aside")?.innerHTML,
            toc: [...document.querySelectorAll("nav a[href^='#']")].map((a) => a.textContent),
            unsafe: document.querySelectorAll("article script, article form, article [onerror], article [href^='javascript:']").length,
            pwned: (window as unknown as { pwned?: number }).pwned ?? null,
        }));
    };
    const receive = async (link: string): Promise<{ context: BrowserContext; page: Page; requests: string[] }> => {
        const context = await receiverBrowser.newContext();
        const page = await context.newPage();
        const requests = iroh(page);
        await page.goto(link);
        return { context, page, requests };
    };
    const message = async (link: string, text: string, timeout = 90_000) => {
        const { context, page } = await receive(link);
        await page.getByText(text, { exact: true }).waitFor({ timeout });
        assert.equal(await page.locator("article").count(), 0);
        await context.close();
    };
    const shareButton = (page: Page) => page.locator("button[aria-busy]");
    const linkField = (page: Page) => page.getByRole("textbox", { name: "Link to this draft" });

    const sharerContext = await browser.newContext();
    await sharerContext.grantPermissions(["clipboard-read", "clipboard-write"]);
    const sharer = await sharerContext.newPage();
    const sharerRequests = iroh(sharer);
    await sharer.goto(`${base}/drafts/`, { waitUntil: "networkidle" });
    await sharer.getByRole("link", { name: "Preview a draft" }).click();
    await sharer.waitForURL(`${base}/preview/`);
    await sharer.setInputFiles('input[type="file"]', file("draft-shared.md", DRAFT));
    await sharer.waitForURL(/\/preview\/draft\/\?d=[0-9a-f]{16}$/);
    const draftUrl = sharer.url();
    const shared = await view(sharer);
    assert.equal(shared.title, "PREVIEW: A shared draft");
    assert.equal(shared.unsafe, 0);
    assert.equal(shared.pwned, null);
    assert.equal(await sharer.locator("#site-header").isVisible(), false);
    assert.equal(sharerRequests.length, 0, "the module is loaded before the reader shares");
    step("sharer: Drafts page, drop page, then the draft on its surface; the iroh module is not loaded");

    await shareButton(sharer).click();
    await sharer.getByRole("switch").click();
    await linkField(sharer).waitFor({ timeout: 90_000 });
    const link = await linkField(sharer).inputValue();
    assert.match(link, new RegExp(`^${base}/shared/#blob[a-z0-9]+$`));
    assert.ok(sharerRequests.some((u) => u.endsWith(".wasm")));
    await sharer.getByRole("button", { name: "Copy link" }).click();
    await sharer.waitForTimeout(300);
    assert.equal(await sharer.evaluate(() => navigator.clipboard.readText()), link);
    assert.equal(await shareButton(sharer).getAttribute("aria-label"), "Shared");
    step(`sharer: link of ${link.length} characters, copied`);
    if (shots)
        await sharer.screenshot({ path: path.join(shots, "sharer.png") });

    {
        const { context, page } = await receive(link);
        await page.getByText("Connecting…", { exact: true }).waitFor({ timeout: 10_000 });
        const received = await view(page);
        assert.deepEqual(received, shared);
        assert.equal(await page.locator("button[aria-busy]").count(), 0);
        if (shots)
            await page.screenshot({ path: path.join(shots, "receiver.png") });
        await context.close();
        step("receiver: same title, text, panel and table of contents; no script, form or handler; no share action");
    }
    {
        const { context, page } = await receive(link.replace("/shared/", "/es/shared/"));
        const received = await view(page);
        assert.equal(received.text, shared.text);
        await context.close();
        step("receiver, Spanish page: same text");
    }

    const ticketFor = (name: string, size: number) => sharer.evaluate(async ([name, size]) => {
        const w = window as unknown as { extra?: { import_blob(b: Uint8Array): Promise<string>; create_share(n: string[], h: string[]): Promise<string> } };
        if (!w.extra) {
            const src = performance.getEntriesByType("resource").map((e) => e.name).find((n) => /\/iroh\/.*\.js$/.test(n))!;
            const mod = await import(src);
            await mod.default();
            w.extra = await mod.SendNode.spawn(null, () => { });
        }
        const hash = await w.extra!.import_blob(new Uint8Array(size as number).fill(32));
        return w.extra!.create_share([name as string], [hash]);
    }, [name, size] as const);
    await message(`${base}/shared/#${await ticketFor("notes.txt", 100)}`, "Not a Markdown file.");
    step("receiver: a share with no Markdown file gives the message");
    await message(`${base}/shared/#${await ticketFor("large.md", 16 * 1024 * 1024 + 1)}`, "Transfer failed.");
    step("receiver: a share above the size limit gives the message");

    await sharer.reload();
    await view(sharer);
    await sharer.waitForFunction(() => document.querySelector("button[aria-busy]")?.getAttribute("aria-label") === "Shared", null, { timeout: 90_000 });
    {
        const { context, page } = await receive(link);
        assert.equal((await view(page)).text, shared.text);
        await context.close();
    }
    step("the sharer reloaded the page: the draft is still there, and the same link works");

    await sharer.getByRole("link", { name: "Preview", exact: true }).click();
    await sharer.waitForURL(`${base}/preview/files/`);
    const row = sharer.getByRole("row", { name: /A shared draft/ });
    await row.getByRole("switch").waitFor();
    await sharer.waitForFunction(() => document.querySelector("tbody [role=switch]")?.getAttribute("aria-checked") === "true" && !document.querySelector("tbody [role=switch]")?.hasAttribute("disabled"), null, { timeout: 90_000 });
    await row.getByRole("switch").click();
    await message(link, "Sharer not reachable.");
    step("the sharer stopped the share in the table: the link gives the message");

    await row.getByRole("switch").click();
    await row.getByRole("button", { name: "Copy link" }).waitFor({ timeout: 90_000 });
    {
        const { context, page } = await receive(link);
        assert.equal((await view(page)).title, "PREVIEW: A shared draft");
        await context.close();
    }
    step("the sharer shared it again in the table: the same link works");

    await sharerContext.close();
    await message(link, "Sharer not reachable.");
    step("the sharer closed the tab: the link gives the message");
    assert.ok(draftUrl.includes("/preview/draft/?d="));
    console.log("PASS");
}
catch (e) {
    failed = true;
    console.error("FAIL:", e);
}
finally {
    if (receiverBrowser !== browser)
        await receiverBrowser.close();
    await browser.close();
}
process.exit(failed ? 1 : 0);
