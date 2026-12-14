"use client";
import { useEffect, useState } from "react";
import { fetchBlockDate, fetchChain, type ChainState } from "@/lib/chain";
import type { Network, Upgrade } from "@/lib/types";

const REFRESH_MS = 30_000;

export interface Chain {
    chain: ChainState | undefined;
    loading: boolean;
    failed: boolean;
}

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
    date?: string;
    active: boolean;
}

export function activationsOn(upgrades: Upgrade[], network: Network, chain: ChainState | undefined): ActivationState[] {
    return upgrades.map((u) => {
        const a = u.activations[network.id];
        const height = chain?.heights[u.id] ?? a?.height;
        const active = height !== undefined && (chain ? height <= chain.tip : a?.date !== undefined);
        return { u, height, date: a?.date, active };
    });
}

export function estimate(a: ActivationState, network: Network, chain: ChainState | undefined, now: number | null): string | undefined {
    if (a.active || a.height === undefined)
        return undefined;
    if (!chain || now === null || !network.spacing)
        return a.u.activations[network.id]?.expected;
    return new Date(now + (a.height - chain.tip) * network.spacing * 1000).toISOString().slice(0, 10);
}
