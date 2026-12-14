
export interface ChainState {
    tip: number;
    heights: Record<string, number>;
}

export const upgradeId = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, "");

export async function fetchChain(api: string, signal?: AbortSignal): Promise<ChainState> {
    const res = await fetch(`${api}/v1/network/blockchain-info`, { signal, cache: "no-store" });
    if (!res.ok)
        throw new Error(`blockchain-info: ${res.status}`);
    const { data } = (await res.json()) as {
        data: {
            blocks: number;
            upgrades?: Record<string, {
                name: string;
                activationheight: number;
            }>;
        };
    };
    const heights: Record<string, number> = {};
    for (const u of Object.values(data.upgrades ?? {}))
        heights[upgradeId(u.name)] = u.activationheight;
    return { tip: data.blocks, heights };
}

export async function fetchBlockDate(api: string, height: number, signal?: AbortSignal): Promise<string> {
    const res = await fetch(`${api}/v1/blocks/${height}`, { signal });
    if (!res.ok)
        throw new Error(`block ${height}: ${res.status}`);
    const { data } = (await res.json()) as {
        data: {
            timestamp: string | number;
        };
    };
    return new Date(Number(data.timestamp) * 1000).toISOString().slice(0, 10);
}
