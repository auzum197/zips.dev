"use client";
import { useEffect, useState } from "react";
import { activationsOn, estimate, useBlockDates, useChain } from "@/lib/use-chain";
import type { Network, Upgrade } from "@/lib/types";

/* The activation of one upgrade on each network: date and height. The page
   has the values of data/upgrades.yaml. The browser then reads the network:
   an activation that is not mined gets its date at the target spacing, and
   one that is mined with no date in the data gets the date of its block. */

function Row({ u, network }: {
    u: Upgrade;
    network: Network;
}) {
    const { chain, loading } = useChain(network);
    const [now, setNow] = useState<number | null>(null);
    useEffect(() => setNow(Date.now()), [chain]);
    const [a] = activationsOn([u], network, chain);
    const blockDates = useBlockDates(network, a.active && !a.date && a.height !== undefined ? [a.height] : []);
    const date = a.date ?? (a.height !== undefined ? blockDates[a.height] : undefined) ?? estimate(a, network, chain, now);
    return (<div className="col-span-3 grid grid-cols-subgrid">
      <dt className="text-muted-foreground">{network.name}</dt>
      <dd className="font-mono tabular-nums">
        {date
            ? <time dateTime={date}>{date}</time>
            // the date comes from the network: a bar holds its place until the first answer
            : loading && a.height !== undefined && <span aria-hidden className="skeleton-bone inline-block h-3.5 w-[10ch] align-middle"/>}
      </dd>
      <dd className="text-right font-mono tabular-nums text-muted-foreground">{a.height !== undefined ? a.height.toLocaleString("en-US") : ""}</dd>
    </div>);
}

export default function UpgradeActivations({ upgrade, networks }: {
    upgrade: Upgrade;
    networks: Network[];
}) {
    return (<>
      {networks.map((n) => (<Row key={n.id} u={upgrade} network={n}/>))}
    </>);
}
