"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Link from "@/i18n/link";
import { cn } from "@/lib/utils";
import { activationsOn, estimate, useBlockDates, useChain } from "@/lib/use-chain";
import type { Network, Upgrade } from "@/lib/types";

export type ZipLink = {
    label: string;
    href: string | null;
    title: string;
};
type Row = {
    u: Upgrade;
    height?: number;
    date?: string;
    active: boolean;
};

const GRID = "grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-4 sm:grid-cols-[3rem_1.25rem_minmax(0,1fr)]";
const num = (n: number) => n.toLocaleString("en-US");
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function useActivations(upgrades: Upgrade[], network: Network, chain: ReturnType<typeof useChain>["chain"], now: number | null): Row[] {
    const base = activationsOn(upgrades, network, chain);
    const blockDates = useBlockDates(network, base.filter((r) => r.active && !r.date && r.height !== undefined).map((r) => r.height!));
    return base.map((r) => ({ ...r, date: r.date ?? (r.height !== undefined ? blockDates[r.height] : undefined) ?? estimate(r, network, chain, now) }));
}

export default function UpgradeTimeline({ upgrades, networks, zips, }: {
    upgrades: Upgrade[];
    networks: Network[];
    zips: Record<string, ZipLink[]>;
}) {
    const t = useTranslations("Upgrades");
    const [netId, setNetId] = useState(networks[0]?.id ?? "");
    const [now, setNow] = useState<number | null>(null);
    const network = networks.find((n) => n.id === netId) ?? networks[0];
    const { chain, loading, failed } = useChain(network);
    const located = Boolean(chain) || loading;

    useEffect(() => {
        const asked = new URLSearchParams(window.location.search).get("network");
        if (asked && networks.some((n) => n.id === asked))
            setNetId(asked);
        setNow(Date.now());
    }, [networks]);
    useEffect(() => {
        if (chain)
            setNow(Date.now());
    }, [chain]);
    const tablist = useRef<HTMLDivElement>(null);
    const line = useRef<HTMLSpanElement>(null);
    useLayoutEffect(() => {
        const list = tablist.current;
        const el = line.current;
        if (!list || !el)
            return;
        const place = () => {
            const tab = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
            if (!tab)
                return;
            el.style.transform = `translateX(${tab.offsetLeft}px) scaleX(${tab.offsetWidth})`;
            el.style.opacity = "1";
        };
        place();
        let first = true;
        const ro = new ResizeObserver(() => {
            if (first) {
                first = false;
                return;
            }
            el.style.transition = "none";
            place();
        });
        ro.observe(list);
        return () => ro.disconnect();
    }, [network.id]);
    const select = (id: string) => {
        if (line.current)
            line.current.style.transition = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "none" : "transform 250ms var(--ease-in-out)";
        setNetId(id);
        const url = new URL(window.location.href);
        if (id === networks[0].id)
            url.searchParams.delete("network");
        else
            url.searchParams.set("network", id);
        window.history.replaceState(null, "", url);
    };

    const rows: Row[] = useActivations(upgrades, network, chain, now).reverse();

    const today = now !== null ? dayOf(now) : undefined;
    const firstActive = rows.findIndex((r) => r.active);
    type Item = Row | "now";
    const groups: {
        year: string;
        items: Item[];
    }[] = [];
    const push = (year: string | undefined, item: Item) => {
        const y = year ?? groups[groups.length - 1]?.year ?? "";
        if (groups[groups.length - 1]?.year !== y)
            groups.push({ year: y, items: [] });
        groups[groups.length - 1].items.push(item);
    };
    rows.forEach((row, i) => {
        if (i === firstActive && located)
            push(today?.slice(0, 4), "now");
        push(row.date?.slice(0, 4), row);
    });
    if (groups.length > 1 && groups[0].year === "")
        groups.splice(0, 2, { year: groups[1].year, items: [...groups[0].items, ...groups[1].items] });
    const lastRow = rows[rows.length - 1];

    return (<div className="mt-6 max-w-[68rem]">
      {networks.length > 1 && (<div ref={tablist} role="tablist" aria-label={t("network")} className="relative mb-8 flex gap-5 border-b border-border-subtle">
          {networks.map((n) => (<button key={n.id} type="button" role="tab" aria-selected={n.id === network.id} data-label={n.name} onClick={() => select(n.id)} className={cn(
                "cursor-pointer pb-2 text-[0.9375rem] outline-none transition-colors duration-150 after:invisible after:block after:h-0 after:overflow-hidden after:font-semibold after:content-[attr(data-label)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring", n.id === network.id ? "font-semibold text-foreground" : "text-muted-foreground hover:text-foreground")}>
              {n.name}
            </button>))}
          <span ref={line} aria-hidden className="pointer-events-none absolute -bottom-px left-0 h-0.5 w-px origin-left bg-foreground opacity-0"/>
        </div>)}
      <div role="tabpanel" aria-label={network.name}>
        {failed && <p role="status" className="mb-6 text-sm text-muted-foreground">{t("noHeight")}</p>}
        {groups.map((g) => (<section key={g.year} className="sm:grid sm:grid-cols-[4.5rem_minmax(0,1fr)] sm:gap-x-2">
            <h2 className="mb-2 self-start sm:sticky sm:top-[var(--sticky-top)] font-display text-xl font-semibold tracking-[-0.02em] sm:mb-0">
              {g.year}
            </h2>
            <ol>
              {g.items.map((item) => item === "now"
                ? (<li key="now" className={cn(GRID, "text-accent")}>
                      <div className="hidden pt-0.5 text-right font-mono text-sm tabular-nums sm:block">{today?.slice(5)}</div>
                      <div className="relative">
                        <span aria-hidden className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border"/>
                        <span aria-hidden className="absolute left-1/2 top-[0.6875rem] h-px w-3 -translate-x-1/2 bg-accent"/>
                      </div>
                      <div className="flex flex-wrap items-baseline gap-x-4 pb-6 sm:grid sm:grid-cols-[7.5rem_6rem_minmax(0,1fr)]">
                        <span className="font-semibold tracking-tight">{t("now")}</span>
                        <span className="font-mono text-sm tabular-nums sm:text-right">
                          {chain ? num(chain.tip) : loading && <Bone className="w-[9ch]"/>}
                        </span>
                      </div>
                    </li>)
                : (<TimelineRow key={item.u.id} row={item} current={located && rows[firstActive] === item} first={rows[0] === item} last={lastRow === item} zips={zips[item.u.id] ?? []} loading={loading}/>))}
            </ol>
          </section>))}
      </div>
    </div>);
}

function Bone({ className }: {
    className?: string;
}) {
    return <span aria-hidden className={cn("skeleton-bone inline-block h-3.5 align-middle", className)}/>;
}

function TimelineRow({ row, current, first, last, zips, loading }: {
    row: Row;
    current: boolean;
    first: boolean;
    last: boolean;
    zips: ZipLink[];
    loading: boolean;
}) {
    const waits = loading && !row.date && row.height !== undefined;
    const { u, height, date, active } = row;
    const chip = "inline-block rounded-md border border-border-subtle px-1.5 py-0.5 font-mono text-xs text-muted-foreground";
    return (<li className={cn(GRID, 
        height === undefined && "opacity-45 transition-opacity duration-150 focus-within:opacity-100 hover:opacity-100")}>
      <div className="hidden pt-0.5 text-right sm:block">
        {date && <time dateTime={date} className="font-mono text-sm tabular-nums text-muted-foreground">{date.slice(5)}</time>}
        {waits && <Bone className="w-[5ch]"/>}
      </div>
      <div className="relative">
        <span aria-hidden className={cn("absolute left-1/2 w-px -translate-x-1/2", active ? "bg-border" : "border-l border-dashed border-input", first ? "top-3" : "top-0", last ? "h-3" : "bottom-0")}/>
        <span aria-hidden className={cn("absolute left-1/2 top-[0.4375rem] size-[9px] -translate-x-1/2 rounded-full", current ? "bg-accent" : active ? "bg-foreground" : "border-2 border-muted-foreground bg-background")}/>
      </div>
      <div className={cn("flex flex-wrap items-baseline gap-x-4 gap-y-1.5 sm:grid sm:grid-cols-[7.5rem_6rem_minmax(0,1fr)]", last ? "pb-2" : "pb-6")}>
        <h3 className="font-semibold tracking-tight">
          <Link href={`/upgrades/${u.id}/`} className="hover:text-accent">
            {u.name}
          </Link>
        </h3>
        {date && <time dateTime={date} className="font-mono text-sm tabular-nums text-muted-foreground sm:hidden">{date}</time>}
        {waits && <span className="sm:hidden"><Bone className="w-[10ch]"/></span>}
        <span className="font-mono text-sm tabular-nums text-muted-foreground sm:text-right">{height !== undefined ? num(height) : ""}</span>
        <ul className="flex w-full flex-wrap gap-1.5 sm:w-auto">
          {zips.map((z) => (<li key={z.label}>
              {z.href
                ? (<Link href={z.href} title={z.title || undefined} className={cn(chip, "transition-transform duration-150 ease-out hover:border-accent hover:text-accent active:scale-[0.97]")}>
                    {z.label}
                  </Link>)
                : <span className={chip}>{z.label}</span>}
            </li>))}
        </ul>
      </div>
    </li>);
}
