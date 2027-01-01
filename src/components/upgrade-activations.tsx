"use client";
import { Fragment, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { activationsOn, estimate, useBlockDates, useChain } from "@/lib/use-chain";
import type { Network, Upgrade } from "@/lib/types";

function Height({ value }: {
    value: number;
}) {
    return (<span className="font-mono font-medium tabular-nums">
      {value.toLocaleString("en-US").split(",").map((group, i) => (<Fragment key={i}>
          {i > 0 && <span className="-mx-[0.16em] text-faint/70">,</span>}
          {group}
        </Fragment>))}
    </span>);
}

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
    return (<TableRow className="hover:bg-transparent">
      <TableCell className="pl-0 pr-8 text-muted-foreground">{network.name}</TableCell>
      <TableCell className="pr-8 text-right">
        {a.height !== undefined && <Height value={a.height}/>}
      </TableCell>
      <TableCell className="pr-0 font-mono tabular-nums text-muted-foreground">
        {date
            ? <time dateTime={date}>{date}</time>
            : loading && a.height !== undefined && <span aria-hidden className="skeleton-bone inline-block h-3.5 w-[10ch] align-middle"/>}
      </TableCell>
    </TableRow>);
}

export default function UpgradeActivations({ upgrade, networks }: {
    upgrade: Upgrade;
    networks: Network[];
}) {
    const t = useTranslations("Upgrades");
    if (networks.length === 0)
        return null;
    return (<Table className="w-fit">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="pl-0 pr-8">{t("network")}</TableHead>
          <TableHead className="pr-8 text-right">{t("height")}</TableHead>
          <TableHead className="pr-0">{t("date")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {networks.map((n) => (<Row key={n.id} u={upgrade} network={n}/>))}
      </TableBody>
    </Table>);
}
