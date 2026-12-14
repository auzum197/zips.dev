/* The live state of a Zcash network, read in the browser from a ZecBlock v1
 * API (https://zecblock.com/docs). No file access: client components use
 * this module. */

export interface ChainState {
    /** Height of the best block. */
    tip: number;
    /** Activation height of each upgrade that the node knows, by upgrade id. */
    heights: Record<string, number>;
}

/** "NU6.1" → "nu61": the id of the upgrade in data/upgrades.yaml. */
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

/** UTC date (YYYY-MM-DD) of the block at a height. */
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
