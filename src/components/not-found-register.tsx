"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import Link from "@/i18n/link";
import type { Locale } from "@/i18n/config";
import type { ZipStatusGroup } from "@/lib/types";
import { cn } from "@/lib/utils";
export type RegisterZip = { number: number; group: ZipStatusGroup; titles: Record<Locale, string> };
const MISSING = 404;
const TONE: Record<ZipStatusGroup, string> = {
    final: "border-success/20 bg-success-soft text-success",
    proposed: "border-purple/20 bg-purple-soft text-purple",
    draft: "border-warn/20 bg-warn-soft text-warn",
    reserved: "border-border/60 bg-muted text-muted-foreground",
    obsolete: "border-destructive/20 bg-danger-soft text-destructive",
    withdrawn: "border-destructive/20 bg-danger-soft text-destructive",
    active: "border-accent/20 bg-accent-soft text-accent",
    other: "border-border/60 bg-muted text-muted-foreground",
};
const edge = (i: number, count: number) => {
    const k = Math.min(1, Math.min(i, count - 1 - i) / 5);
    return 0.62 + 0.38 * k * k * (3 - 2 * k);
};
/**
 * The 404 page. Each number around 404 fills the screen below the top bar,
 * in number order. A number that is a ZIP has its status colour and is the
 * link to the ZIP; its title shows in a tooltip that moves with the pointer.
 * A number that is not a ZIP is a wireframe cell. 404 is a large cell in the
 * centre, and the cells fade near the edges of the screen.
 */
export default function NotFoundRegister({ zips }: { zips: RegisterZip[] }) {
    const t = useTranslations("NotFound");
    const locale = useLocale() as Locale;
    const grid = useRef<HTMLOListElement>(null);
    const tip = useRef<HTMLDivElement>(null);
    const [top, setTop] = useState(0);
    const [dim, setDim] = useState<{ cols: number; rows: number } | null>(null);
    useLayoutEffect(() => {
        const header = document.getElementById("site-header");
        if (!header)
            return;
        const measure = () => setTop(Math.max(0, header.getBoundingClientRect().bottom));
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(header);
        return () => ro.disconnect();
    }, []);
    useLayoutEffect(() => {
        const el = grid.current;
        if (!el)
            return;
        const measure = () => {
            const odd = (n: number) => Math.max(5, n % 2 ? n : n - 1);
            const cols = odd(Math.floor(el.clientWidth / (el.clientWidth < 600 ? 46 : 58)));
            const rows = odd(Math.floor(el.clientHeight / 36));
            setDim((d) => (d && d.cols === cols && d.rows === rows ? d : { cols, rows }));
        };
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    useEffect(() => {
        const el = grid.current, box = tip.current;
        if (!el || !box || !matchMedia("(hover: hover) and (pointer: fine)").matches)
            return;
        const close = () => box.removeAttribute("data-open");
        const move = (e: PointerEvent) => {
            const zip = e.pointerType === "touch" ? null : (e.target as Element).closest?.<HTMLElement>(".nf-zip");
            if (!zip)
                return close();
            if (box.textContent !== zip.dataset.title)
                box.textContent = zip.dataset.title ?? "";
            const w = box.offsetWidth, h = box.offsetHeight;
            const x = e.clientX + 14 + w > innerWidth - 8 ? e.clientX - 14 - w : e.clientX + 14;
            const y = e.clientY + 18 + h > innerHeight - 8 ? e.clientY - 12 - h : e.clientY + 18;
            box.style.transform = `translate(${Math.max(8, x)}px, ${y}px)`;
            box.setAttribute("data-open", "");
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerleave", close);
        return () => {
            el.removeEventListener("pointermove", move);
            el.removeEventListener("pointerleave", close);
        };
    }, []);
    const byNumber = useMemo(() => new Map(zips.map((z) => [z.number, z])), [zips]);
    const cols = dim?.cols ?? 0, rows = dim?.rows ?? 0;
    const cx = (cols - 1) / 2, cy = (rows - 1) / 2;
    const places: { x: number; y: number }[] = [];
    for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++)
            if (Math.abs(x - cx) > 1 || Math.abs(y - cy) > 1)
                places.push({ x, y });
    const left = places.findIndex((p) => p.y === cy && p.x === cx - 2);
    return (<div className="nf-stage" style={{ top }}>
      <h1 className="sr-only">{t("title")}</h1>
      <ol ref={grid} className="nf-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
        {dim && <li className="nf-hole" aria-current="page" style={{ gridColumn: `${cx} / span 3`, gridRow: `${cy} / span 3` }}>{MISSING}</li>}
        {places.map((p, i) => {
            const n = i <= left ? MISSING - 1 - (left - i) : MISSING + (i - left);
            const style = { animationDelay: `${Math.round(Math.hypot(p.x - cx, p.y - cy) * 24)}ms`, opacity: edge(p.x, cols) * edge(p.y, rows) };
            const zip = byNumber.get(n);
            if (!zip)
                return <li key={n} className="nf-cell nf-none" style={style} data-bar={n >= 0 ? ((n * 7) % 4) + 1 : undefined} aria-hidden/>;
            return (<li key={n} className="nf-cell" style={style}>
              <Link href={`/zip/${n}/`} data-title={zip.titles[locale]} className={cn("nf-zip border", TONE[zip.group])}>
                {n}
                <span className="sr-only">{zip.titles[locale]}</span>
              </Link>
            </li>);
        })}
      </ol>
      <div ref={tip} className="nf-tip" aria-hidden/>
    </div>);
}
