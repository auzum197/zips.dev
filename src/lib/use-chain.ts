"use client";
import { useEffect, useState } from "react";
import { fetchBlockDate, fetchChain, type ChainState } from "@/lib/chain";
import type { Network, Upgrade } from "@/lib/types";

/* The live state of a network in a component: see src/lib/chain.ts. */

const REFRESH_MS = 30_000;

export interface Chain {
    chain: ChainState | undefined;
    /** The first answer is not here yet. False after an answer or a failure. */
    loading: boolean;
    /** The network gave no answer, and the page has none from before. */
    failed: boolean;
}

/** Tip and activation heights of a network, read again every 30 seconds while the page is visible. */
export function useChain(network: Network): Chain {
    const [chains, setChains] = useState<Record<string, ChainState>>({});
    const [failed, setFailed] = useState<Record<string, boolean>>({});
    const { id, api } = network;
    useEffect(() => {
        if (!api)
            return;
        const ctl = new AbortController();
        const load = () => {
            if (document.hidden)
                return;
            fetchChain(api, ctl.signal)
                .then((chain) => setChains((prev) => ({ ...prev, [id]: chain })))
                // no answer: the page keeps what it has
                .catch(() => {
                    if (!ctl.signal.aborted)
                        setFailed((prev) => ({ ...prev, [id]: true }));
                });
        };
        load();
        const timer = setInterval(load, REFRESH_MS);
        document.addEventListener("visibilitychange", load);
        return () => {
            ctl.abort();
            clearInterval(timer);
            document.removeEventListener("visibilitychange", load);
        };
    }, [id, api]);
    return { chain: chains[id], loading: Boolean(api) && !chains[id] && !failed[id], failed: !chains[id] && Boolean(failed[id]) };
}

/** Dates of activation blocks that are mined and have no date in the data. */
export function useBlockDates(network: Network, heights: number[]): Record<number, string> {
    const [dates, setDates] = useState<Record<string, string>>({});
    const { id, api } = network;
    const wanted = heights.join(",");
    useEffect(() => {
        if (!api || !wanted)
            return;
        const ctl = new AbortController();
        for (const h of wanted.split(",").map(Number)) {
            fetchBlockDate(api, h, ctl.signal)
                .then((date) => setDates((prev) => ({ ...prev, [`${id}:${h}`]: date })))
                .catch(() => { });
        }
        return () => ctl.abort();
    }, [id, api, wanted]);
    const out: Record<number, string> = {};
    for (const h of heights) {
        const date = dates[`${id}:${h}`];
        if (date)
            out[h] = date;
    }
    return out;
}

export interface ActivationState {
    u: Upgrade;
    height?: number;
    /** From the data. Not set for an activation block with no recorded date. */
    date?: string;
    active: boolean;
}

/** The activation of each upgrade on a network. With no answer from the
 *  network, an activation with a date in the data is in the past. */
export function activationsOn(upgrades: Upgrade[], network: Network, chain: ChainState | undefined): ActivationState[] {
    return upgrades.map((u) => {
        const a = u.activations[network.id];
        const height = chain?.heights[u.id] ?? a?.height;
        const active = height !== undefined && (chain ? height <= chain.tip : a?.date !== undefined);
        return { u, height, date: a?.date, active };
    });
}

/** The date of an activation that is not mined yet: from the tip at the
 *  target spacing, and before the tip is known, the expected date of the data. */
export function estimate(a: ActivationState, network: Network, chain: ChainState | undefined, now: number | null): string | undefined {
    if (a.active || a.height === undefined)
        return undefined;
    if (!chain || now === null || !network.spacing)
        return a.u.activations[network.id]?.expected;
    return new Date(now + (a.height - chain.tip) * network.spacing * 1000).toISOString().slice(0, 10);
}
