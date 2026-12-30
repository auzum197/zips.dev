import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import * as zlib from "node:zlib";
import type { CSSProperties, ReactElement, ReactNode } from "react";

const W = 1200;
const H = 630;
const INK = "#ebe7da";
const SURFACE = "#0c0c0b";
const COLS = 12;
const GRID = { top: 44, left: 48, width: W - 96, size: 31, pitch: 41 };
const CELL = GRID.width / COLS;
const VIGNETTE_LEVEL = 8;
const DEFLATE_LEVEL = 6;
const MAX_WORKERS = 10;
const WORKER_THRESHOLD = 8;

const STATUS_COLOR: Record<string, string> = {
    Final: "#6de77e",
    Active: "#86d5ff",
    Proposed: "#e8baff",
    Draft: "#fbc24b",
    Reserved: "#6e6e6e",
    Obsolete: "#ffbab2",
    Withdrawn: "#ffbab2",
};

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

const crc32 = (buf: Buffer): number => {
    if (typeof zlib.crc32 === "function") return zlib.crc32(buf) >>> 0;
    let c = 0xffffffff;
    for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const frame = Buffer.alloc(body.length + 8);
    frame.writeUInt32BE(data.length, 0);
    body.copy(frame, 4);
    frame.writeUInt32BE(crc32(body), body.length + 4);
    return frame;
};

const IHDR_DATA = (() => {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(W, 0);
    header.writeUInt32BE(H, 4);
    header.set([8, 2, 0, 0, 0], 8);
    return header;
})();

const IHDR_CHUNK = chunk("IHDR", IHDR_DATA);
const IEND_CHUNK = chunk("IEND", Buffer.alloc(0));

const pngFromRows = (rows: Buffer): Buffer =>
    Buffer.concat([PNG_SIG, IHDR_CHUNK, chunk("IDAT", zlib.deflateSync(rows, { level: DEFLATE_LEVEL })), IEND_CHUNK]);

export interface IndexItem {
    number: number;
    color: string;
    left: number;
    top: number;
    fade: number;
}

export interface CardTask {
    name: string;
    title: string;
    line: string;
    visibleLit: number[];
    indexKey: string;
}

export interface OgManifest {
    cards: Record<string, string>;
    icon?: string;
}

export interface GlobalHashInputs {
    scriptSource: Buffer;
    satoriPackageJson: Buffer;
    resvgPackageJson: Buffer;
    fontBuffers: Buffer[];
    index: IndexItem[];
    deflateLevel: number;
    runtime: {
        platform: string;
        arch: string;
        zlib: string;
    };
}

export interface IconHashInputs {
    scriptSource: Buffer;
    resvgPackageJson: Buffer;
    iconSvg: Buffer;
    runtime: {
        platform: string;
        arch: string;
    };
}

interface FontEntry {
    name: string;
    data: Buffer;
    weight: 400 | 500 | 700;
    style: "normal";
}

interface WorkerInit {
    ogWorker: true;
    root: string;
    ogDir: string;
    index: IndexItem[];
    alphaSab: SharedArrayBuffer;
    thresholdSab: SharedArrayBuffer;
    unlitUnderSab: SharedArrayBuffer | null;
    unlitBaseRowsSab: SharedArrayBuffer | null;
}

type WorkerMessage = { type: "batch"; tasks: CardTask[] } | { type: "done" };

interface ZipEntry {
    slug: string;
    number: number | null;
    displayNumber: string;
    kind: "zip" | "draft";
    title: string;
    abstract: string;
    category: string;
    status: string;
}

const el = (type: string, style: CSSProperties, children?: ReactNode): ReactElement => ({
    type,
    props: { style, children },
    key: null,
});

const statusColor = (status: string): string =>
    STATUS_COLOR[(status ?? "").match(/Final|Active|Proposed|Draft|Reserved|Obsolete|Withdrawn/)?.[0] ?? ""] ?? "#6e6e6e";

export const clean = (s: string): string => (s ?? "")
    .replace(/\s+/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(^|\s)#{1,6}\s+/g, "$1")
    .replace(/\\/g, "")
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/ - /g, ", ")
    .replace(/[*_`]/g, "")
    .trim();

export const fit = (text: string, max = 40): string => {
    if (!text || text.length <= max + 4) return text;
    const cut = text.slice(0, max);
    return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 20)).trimEnd()}…`;
};

export const computeGlobalHash = (inputs: GlobalHashInputs): string => {
    const hash = createHash("sha256");
    hash.update(inputs.scriptSource);
    hash.update("\0");
    hash.update(inputs.satoriPackageJson);
    hash.update("\0");
    hash.update(inputs.resvgPackageJson);
    hash.update("\0");
    hash.update(JSON.stringify({
        deflateLevel: inputs.deflateLevel,
        runtime: inputs.runtime,
        index: inputs.index,
    }));
    for (const font of inputs.fontBuffers) {
        hash.update("\0");
        hash.update(font);
    }
    return hash.digest("hex");
};

export const computeCardHash = (
    globalHash: string,
    card: Pick<CardTask, "title" | "line" | "indexKey">,
): string =>
    createHash("sha256")
        .update(globalHash)
        .update("\0")
        .update(card.title)
        .update("\0")
        .update(card.line)
        .update("\0")
        .update(card.indexKey)
        .digest("hex");

export const computeIconHash = (inputs: IconHashInputs): string =>
    createHash("sha256")
        .update(inputs.scriptSource)
        .update("\0")
        .update(inputs.resvgPackageJson)
        .update("\0")
        .update(JSON.stringify(inputs.runtime))
        .update("\0")
        .update(inputs.iconSvg)
        .digest("hex");

const fileNonEmpty = (path: string): boolean => {
    if (!existsSync(path)) return false;
    try {
        return statSync(path).size > 0;
    } catch {
        return false;
    }
};

export const planCards = (
    cards: CardTask[],
    globalHash: string,
    prevManifest: OgManifest,
    ogDir: string,
): { dirty: CardTask[]; nextCards: Record<string, string>; expectedFiles: Set<string> } => {
    const dirty: CardTask[] = [];
    const nextCards: Record<string, string> = {};
    const expectedFiles = new Set<string>();
    for (const c of cards) {
        const hash = computeCardHash(globalHash, c);
        nextCards[c.name] = hash;
        const filename = `${c.name}.png`;
        expectedFiles.add(filename);
        if (prevManifest.cards[c.name] !== hash || !fileNonEmpty(join(ogDir, filename))) {
            dirty.push(c);
        }
    }
    return { dirty, nextCards, expectedFiles };
};

export const pruneStaleCards = (ogDir: string, expectedFiles: Set<string>): string[] => {
    const removed: string[] = [];
    for (const entry of readdirSync(ogDir)) {
        if (entry.endsWith(".png") && !expectedFiles.has(entry)) {
            rmSync(join(ogDir, entry));
            removed.push(entry);
        }
    }
    return removed;
};

const loadFonts = (root: string): FontEntry[] => {
    const fontFile = (pkg: string, weight: number): Buffer =>
        readFileSync(join(root, "node_modules", "@fontsource", pkg, "files", `${pkg}-latin-${weight}-normal.woff`));
    return [
        { name: "Geist", data: fontFile("geist-sans", 400), weight: 400, style: "normal" },
        { name: "Geist Mono", data: fontFile("geist-mono", 400), weight: 400, style: "normal" },
        { name: "Geist Mono", data: fontFile("geist-mono", 700), weight: 700, style: "normal" },
        { name: "Plex Mono", data: fontFile("ibm-plex-mono", 500), weight: 500, style: "normal" },
    ];
};

const indexLayer = (index: IndexItem[], visibleLit: number[]): ReactElement => {
    const spot = visibleLit.length > 0;
    const litSet = spot ? new Set(visibleLit) : null;
    return el(
        "div",
        { width: W, height: H, display: "flex", backgroundColor: SURFACE, overflow: "hidden" },
        index.map((n) => {
            const on = litSet !== null && litSet.has(n.number);
            return el(
                "div",
                {
                    position: "absolute",
                    top: n.top,
                    left: n.left,
                    width: CELL,
                    display: "flex",
                    justifyContent: "flex-end",
                    fontFamily: "Geist Mono",
                    fontWeight: on ? 700 : 400,
                    fontSize: GRID.size,
                    lineHeight: 1,
                    color: n.color,
                    opacity: n.fade * (on ? 1 : spot ? 0.32 : 0.95),
                    ...(on ? { textShadow: `0 0 10px ${n.color}47` } : {}),
                },
                String(n.number),
            );
        }),
    );
};

const copyLayer = (title: string, line: string): ReactElement =>
    el("div", { width: W, height: H, display: "flex" }, [
        el(
            "section",
            { position: "absolute", left: 72, bottom: 68, width: 940, display: "flex", flexDirection: "column" },
            [
                el(
                    "h1",
                    {
                        margin: 0,
                        fontFamily: "Geist",
                        fontWeight: 400,
                        fontSize: 66,
                        lineHeight: 1.06,
                        letterSpacing: "-0.015em",
                        color: INK,
                        lineClamp: 2,
                    },
                    title,
                ),
                ...(line
                    ? [
                        el(
                            "p",
                            {
                                margin: "22px 0 0",
                                maxWidth: 900,
                                fontFamily: "Geist Mono",
                                fontWeight: 400,
                                fontSize: 27,
                                lineHeight: 1.35,
                                color: "rgba(235, 231, 218, 0.72)",
                                lineClamp: 2,
                            },
                            line,
                        ),
                    ]
                    : []),
            ],
        ),
    ]);

const buildVignetteTables = () => {
    const alphaSab = new SharedArrayBuffer(W * H * 4);
    const thresholdSab = new SharedArrayBuffer(W * H * 4);
    const vignetteAlpha = new Float32Array(alphaSab);
    const threshold = new Float32Array(thresholdSab);
    const rx = 1440;
    const ry = 945;
    for (let y = 0; y < H; y++) {
        const dy = (H - y - 0.5) / ry;
        const row = y * W;
        const ty = 0.00583715 * y;
        for (let x = 0; x < W; x++) {
            const t = Math.hypot((x + 0.5) / rx, dy);
            let a = 0;
            if (t < 0.28) a = 1 + (-0.12 * t) / 0.28;
            else if (t < 0.48) a = 0.88 + (-0.43 * (t - 0.28)) / 0.2;
            else if (t < 0.68) a = 0.45 + (-0.45 * (t - 0.48)) / 0.2;
            vignetteAlpha[row + x] = a;
            threshold[row + x] = (52.9829189 * ((0.06711056 * x + ty) % 1)) % 1;
        }
    }
    return { alphaSab, thresholdSab, vignetteAlpha, threshold };
};

const precomputeBaseRows = (
    under: Uint8Array,
    vignetteAlpha: Float32Array,
    threshold: Float32Array,
    target?: Uint8Array,
): Buffer => {
    const stride = W * 3 + 1;
    const rows = target ? Buffer.from(target.buffer, target.byteOffset, target.byteLength) : Buffer.alloc(stride * H);
    for (let y = 0; y < H; y++) {
        const rowBase = y * stride + 1;
        const pBase = y * W;
        for (let x = 0; x < W; x++) {
            const p = pBase + x;
            const a = vignetteAlpha[p];
            const oneMinusA = 1 - a;
            const vigAdd = VIGNETTE_LEVEL * a;
            const th = threshold[p];
            const u = p * 4;
            const d = rowBase + x * 3;
            const r = Math.floor(under[u] * oneMinusA + vigAdd + th);
            const g = Math.floor(under[u + 1] * oneMinusA + vigAdd + th);
            const b = Math.floor(under[u + 2] * oneMinusA + vigAdd + th);
            rows[d] = r > 255 ? 255 : r;
            rows[d + 1] = g > 255 ? 255 : g;
            rows[d + 2] = b > 255 ? 255 : b;
        }
    }
    return rows;
};

const composeOntoBaseRows = (
    under: Uint8Array,
    baseRows: Uint8Array,
    over: Buffer,
    vignetteAlpha: Float32Array,
    threshold: Float32Array,
    rowsBuf: Buffer,
): Buffer => {
    rowsBuf.set(baseRows);
    const over32 = new Uint32Array(over.buffer, over.byteOffset, W * H);
    const stride = W * 3 + 1;
    for (let y = 0; y < H; y++) {
        const pBase = y * W;
        const rowBase = y * stride + 1;
        for (let x = 0; x < W; x++) {
            const p = pBase + x;
            if (over32[p] === 0) continue;
            const o = p * 4;
            const a = vignetteAlpha[p];
            const oneMinusA = 1 - a;
            const vigAdd = VIGNETTE_LEVEL * a;
            const cover = over[o + 3] / 255;
            const oneMinusCover = 1 - cover;
            const th = threshold[p];
            const d = rowBase + x * 3;
            const r = Math.floor(over[o] + (under[o] * oneMinusA + vigAdd) * oneMinusCover + th);
            const g = Math.floor(over[o + 1] + (under[o + 1] * oneMinusA + vigAdd) * oneMinusCover + th);
            const b = Math.floor(over[o + 2] + (under[o + 2] * oneMinusA + vigAdd) * oneMinusCover + th);
            rowsBuf[d] = r > 255 ? 255 : r;
            rowsBuf[d + 1] = g > 255 ? 255 : g;
            rowsBuf[d + 2] = b > 255 ? 255 : b;
        }
    }
    return rowsBuf;
};

const createRasterizer = async () => {
    const [{ default: satori }, { Resvg }] = await Promise.all([
        import("satori"),
        import("@resvg/resvg-js"),
    ]);
    return async (layer: ReactElement, fonts: FontEntry[]): Promise<Buffer> => {
        const svg = await satori(layer, { width: W, height: H, fonts });
        return new Resvg(svg, {
            fitTo: { mode: "width", value: W },
            font: { loadSystemFonts: false },
        }).render().pixels;
    };
};

const runWorker = async (init: WorkerInit): Promise<void> => {
    const fonts = loadFonts(init.root);
    const rasterize = await createRasterizer();
    const vignetteAlpha = new Float32Array(init.alphaSab);
    const threshold = new Float32Array(init.thresholdSab);
    const unlitUnder = init.unlitUnderSab ? new Uint8Array(init.unlitUnderSab) : null;
    const unlitBaseRows = init.unlitBaseRowsSab ? new Uint8Array(init.unlitBaseRowsSab) : null;
    const rowsBuf = Buffer.alloc((W * 3 + 1) * H);
    const localCache = new Map<string, { under: Uint8Array; baseRows: Uint8Array }>();

    parentPort!.on("message", async (msg: WorkerMessage) => {
        if (msg.type === "done") {
            parentPort!.close();
            return;
        }
        for (const c of msg.tasks) {
            let under: Uint8Array;
            let baseRows: Uint8Array;
            if (c.indexKey === "" && unlitUnder && unlitBaseRows) {
                under = unlitUnder;
                baseRows = unlitBaseRows;
            } else {
                let cached = localCache.get(c.indexKey);
                if (!cached) {
                    const u = await rasterize(indexLayer(init.index, c.visibleLit), fonts);
                    const b = precomputeBaseRows(u, vignetteAlpha, threshold);
                    cached = { under: u, baseRows: b };
                    localCache.set(c.indexKey, cached);
                }
                under = cached.under;
                baseRows = cached.baseRows;
            }
            const over = await rasterize(copyLayer(c.title, c.line), fonts);
            composeOntoBaseRows(under, baseRows, over, vignetteAlpha, threshold, rowsBuf);
            writeFileSync(join(init.ogDir, `${c.name}.png`), pngFromRows(rowsBuf));
        }
        parentPort!.postMessage({ type: "ready" });
    });

    parentPort!.postMessage({ type: "ready" });
};

const runMain = async (): Promise<void> => {
    const scriptPath = fileURLToPath(import.meta.url);
    const root = resolve(dirname(scriptPath), "..");
    const ogDir = join(root, "public", "og");
    const cacheDir = join(root, ".cache");
    const manifestPath = join(cacheDir, "og-manifest.json");
    mkdirSync(ogDir, { recursive: true });

    const readJson = <T,>(rel: string): T => JSON.parse(readFileSync(join(root, rel), "utf8")) as T;
    const { zips = [] } = readJson<{ zips?: ZipEntry[] }>("public/api/zips.json");

    const index: IndexItem[] = zips
        .filter((z): z is ZipEntry & { number: number } => z.number !== null && z.kind === "zip")
        .sort((a, b) => a.number - b.number)
        .map((z, i, all) => {
            const col = i % COLS;
            const row = Math.floor(i / COLS);
            const height = Math.ceil(all.length / COLS) * GRID.pitch - (GRID.pitch - GRID.size);
            const r = Math.hypot((GRID.width - ((col + 1) * CELL - 27)) / GRID.width, (row * GRID.pitch + GRID.size / 2) / height);
            return {
                number: z.number,
                color: statusColor(z.status),
                left: GRID.left + col * CELL,
                top: GRID.top + row * GRID.pitch,
                fade: Math.min(1, Math.max(0, (0.76 - r) / 0.38)),
            };
        })
        .filter((n) => n.fade > 0.01);

    const visibleSet = new Set(index.map((n) => n.number));

    const prs = readJson<{ prs?: Array<{ number: number; title: string; author: string | null; bodyExcerpt: string; zipRefs?: number[] }> | null }>("public/api/prs.json");
    const upgrades = readJson<{ upgrades?: Array<{ id: string; name: string; summary?: string; zips?: number[] }> }>("public/api/upgrades.json").upgrades ?? [];
    const external = readJson<{ sources?: Array<{ id: string; label: string; note?: string | null }> }>("public/api/external.json");

    const renderedAbstract = (slug: string): string => {
        try {
            const html = readFileSync(join(root, "content", "rendered", `${slug}.html`), "utf8");
            const heading = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/g;
            let m: RegExpExecArray | null;
            let from = -1;
            while ((m = heading.exec(html))) {
                const text = m[1].replace(/<[^>]+>/g, "").replace(/#/g, "").trim();
                if (text.toLowerCase() === "abstract") {
                    from = m.index + m[0].length;
                    break;
                }
            }
            if (from < 0) return "";
            const p = html.slice(from).match(/<p[^>]*>([\s\S]*?)<\/p>/i);
            if (!p) return "";
            return p[1]
                .replace(/<[^>]+>/g, " ")
                .replace(/&amp;/g, "&")
                .replace(/&lt;/g, "<")
                .replace(/&gt;/g, ">")
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'")
                .replace(/\s+/g, " ")
                .trim();
        } catch {
            return "";
        }
    };

    const sectionCards = readJson<Array<{ slug: string; headline: string; line: string }>>(join("scripts", "og-cards.json")).map((c) => ({
        name: c.slug,
        title: c.headline,
        line: c.line,
        lit: [] as number[],
    }));

    const rawCards = [
        ...sectionCards,
        ...zips
            .filter((z) => z.number !== null && z.kind === "zip")
            .map((z) => ({ name: z.slug, title: z.title, line: z.abstract || renderedAbstract(z.slug) || z.category || z.status || "", lit: [z.number as number] })),
        ...zips
            .filter((z) => z.kind === "draft")
            .map((z) => ({ name: z.slug, title: z.title, line: z.abstract || renderedAbstract(z.slug) || z.category || "", lit: [] })),
        ...(prs?.prs ?? []).map((p) => ({ name: `pr-${p.number}`, title: p.title, line: p.bodyExcerpt || `by ${p.author}`, lit: p.zipRefs ?? [] })),
        ...upgrades.map((u) => ({ name: `upgrade-${u.id}`, title: u.name, line: u.summary ?? "", lit: u.zips ?? [] })),
        ...(external?.sources ?? []).map((s) => ({ name: `external-${s.id}`, title: s.label, line: s.note ?? "", lit: [] })),
    ];

    const cards: CardTask[] = rawCards.map((c) => {
        const visibleLit = [...new Set(c.lit.filter((n) => visibleSet.has(n)))].sort((a, b) => a - b);
        return {
            name: c.name,
            title: fit(clean(c.title), 52),
            line: fit(clean(c.line), 92),
            visibleLit,
            indexKey: visibleLit.join(","),
        };
    });

    const fonts = loadFonts(root);
    const scriptSource = readFileSync(scriptPath);
    const satoriPackageJson = readFileSync(join(root, "node_modules", "satori", "package.json"));
    const resvgPackageJson = readFileSync(join(root, "node_modules", "@resvg", "resvg-js", "package.json"));
    const iconSvg = readFileSync(join(root, "src", "app", "icon.svg"));

    const globalHash = computeGlobalHash({
        scriptSource,
        satoriPackageJson,
        resvgPackageJson,
        fontBuffers: fonts.map((f) => f.data),
        index,
        deflateLevel: DEFLATE_LEVEL,
        runtime: {
            platform: process.platform,
            arch: process.arch,
            zlib: process.versions.zlib,
        },
    });

    const iconHash = computeIconHash({
        scriptSource,
        resvgPackageJson,
        iconSvg,
        runtime: {
            platform: process.platform,
            arch: process.arch,
        },
    });

    let prevManifest: OgManifest = { cards: {} };
    if (existsSync(manifestPath)) {
        try {
            const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as Partial<OgManifest>;
            if (parsed && typeof parsed.cards === "object" && parsed.cards !== null) {
                prevManifest = { cards: parsed.cards, icon: parsed.icon };
            }
        } catch {
            prevManifest = { cards: {} };
        }
    }

    const { dirty, nextCards, expectedFiles } = planCards(cards, globalHash, prevManifest, ogDir);
    pruneStaleCards(ogDir, expectedFiles);

    if (dirty.length > 0) {
        const { alphaSab, thresholdSab, vignetteAlpha, threshold } = buildVignetteTables();
        const workerCount = dirty.length <= WORKER_THRESHOLD
            ? 1
            : Math.min(availableParallelism(), MAX_WORKERS, Math.ceil(dirty.length / 4));

        if (workerCount <= 1) {
            const rasterize = await createRasterizer();
            const cache = new Map<string, { under: Uint8Array; baseRows: Uint8Array }>();
            const rowsBuf = Buffer.alloc((W * 3 + 1) * H);
            for (const c of dirty) {
                let entry = cache.get(c.indexKey);
                if (!entry) {
                    const u = await rasterize(indexLayer(index, c.visibleLit), fonts);
                    const b = precomputeBaseRows(u, vignetteAlpha, threshold);
                    entry = { under: u, baseRows: b };
                    cache.set(c.indexKey, entry);
                }
                const over = await rasterize(copyLayer(c.title, c.line), fonts);
                composeOntoBaseRows(entry.under, entry.baseRows, over, vignetteAlpha, threshold, rowsBuf);
                writeFileSync(join(ogDir, `${c.name}.png`), pngFromRows(rowsBuf));
            }
        } else {
            const unlitDirty = dirty.filter((c) => c.indexKey === "");
            const litGroups = new Map<string, CardTask[]>();
            for (const c of dirty) {
                if (c.indexKey !== "") {
                    const list = litGroups.get(c.indexKey);
                    if (list) list.push(c);
                    else litGroups.set(c.indexKey, [c]);
                }
            }

            let unlitUnderSab: SharedArrayBuffer | null = null;
            let unlitBaseRowsSab: SharedArrayBuffer | null = null;
            if (unlitDirty.length > 0) {
                const rasterize = await createRasterizer();
                const unlitUnder = await rasterize(indexLayer(index, []), fonts);
                unlitUnderSab = new SharedArrayBuffer(unlitUnder.byteLength);
                new Uint8Array(unlitUnderSab).set(unlitUnder);
                unlitBaseRowsSab = new SharedArrayBuffer((W * 3 + 1) * H);
                precomputeBaseRows(unlitUnder, vignetteAlpha, threshold, new Uint8Array(unlitBaseRowsSab));
            }

            const batches: CardTask[][] = [];
            for (const group of litGroups.values()) batches.push(group);
            for (let i = 0; i < unlitDirty.length; i += 4) batches.push(unlitDirty.slice(i, i + 4));

            let nextBatch = 0;
            const poolSize = Math.min(workerCount, batches.length);
            await Promise.all(
                Array.from({ length: poolSize }, () =>
                    new Promise<void>((resolveWorker, rejectWorker) => {
                        const w = new Worker(scriptPath, {
                            workerData: {
                                ogWorker: true,
                                root,
                                ogDir,
                                index,
                                alphaSab,
                                thresholdSab,
                                unlitUnderSab,
                                unlitBaseRowsSab,
                            } satisfies WorkerInit,
                        });
                        w.on("message", () => {
                            if (nextBatch < batches.length) {
                                w.postMessage({ type: "batch", tasks: batches[nextBatch++] } satisfies WorkerMessage);
                            } else {
                                w.postMessage({ type: "done" } satisfies WorkerMessage);
                            }
                        });
                        w.on("error", rejectWorker);
                        w.on("exit", (code) => {
                            if (code === 0) resolveWorker();
                            else rejectWorker(new Error(`Worker exited with code ${code}`));
                        });
                    }),
                ),
            );
        }
    }

    const iconPath = join(root, "public", "apple-touch-icon.png");
    const iconDirty = prevManifest.icon !== iconHash || !fileNonEmpty(iconPath);
    if (iconDirty) {
        const { Resvg } = await import("@resvg/resvg-js");
        writeFileSync(
            iconPath,
            new Resvg(iconSvg.toString("utf8"), {
                fitTo: { mode: "width", value: 180 },
                font: { loadSystemFonts: false },
            }).render().asPng(),
        );
    }

    const nextManifest: OgManifest = { cards: nextCards, icon: iconHash };
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(manifestPath, JSON.stringify(nextManifest));

    const version = createHash("sha256").update(JSON.stringify(nextManifest)).digest("hex").slice(0, 12);
    const versionPath = join(ogDir, "version.txt");
    if (!existsSync(versionPath) || readFileSync(versionPath, "utf8") !== version) {
        writeFileSync(versionPath, version);
    }

    console.log("drew", `${dirty.length}/${cards.length} cards -> public/og/`);
    if (iconDirty) console.log("drew public/apple-touch-icon.png");
};

const isOgWorker = !isMainThread
    && typeof workerData === "object"
    && workerData !== null
    && "ogWorker" in workerData
    && (workerData as { ogWorker?: unknown }).ogWorker === true;

const isDirectRun = isMainThread
    && typeof process.argv[1] === "string"
    && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isOgWorker) {
    await runWorker(workerData as WorkerInit);
} else if (isDirectRun) {
    await runMain();
}
