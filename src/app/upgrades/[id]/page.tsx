import type { Metadata } from "next";
import { ogMetadata } from "@/lib/og";
import { getTranslations } from "next-intl/server";
import Link from "@/i18n/link";
import { notFound } from "next/navigation";
import { labels } from "@/i18n/labels";
import StatusBadge from "@/components/status-badge";
import UpgradeZipTable from "@/components/upgrade-zip-table";
import UpgradeActivations from "@/components/upgrade-activations";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { getNetworks, getUpgradeDocs, getUpgrades, prBaseHref, prsForUpgrade } from "@/lib/data";
import type { Upgrade } from "@/lib/types";
function getUpgrade(id: string): Upgrade | undefined {
    return getUpgrades().find((u) => u.id === id);
}
export function generateStaticParams(): {
    id: string;
}[] {
    return getUpgrades().map((u) => ({ id: u.id }));
}
export async function generateMetadata({ params, }: {
    params: Promise<{
        id: string;
    }>;
}): Promise<Metadata> {
    const { id } = await params;
    const u = getUpgrade(id);
    if (!u)
        return { title: (await getTranslations("Upgrades"))("notFound") };
    const name = u.name.toUpperCase() === u.code.toUpperCase() ? u.name : `${u.name} (${u.code})`;
    return ogMetadata({
        title: name,
        description: labels(await getTranslations("Data")).upgradeSummary(u.id, u.summary),
        path: `/upgrades/${id}/`,
        card: `upgrade-${id}`,
    });
}
export default async function UpgradePage({ params, }: {
    params: Promise<{
        id: string;
    }>;
}) {
    const { id } = await params;
    const u = getUpgrade(id);
    if (!u)
        notFound();
    const docs = getUpgradeDocs(u);
    const networks = getNetworks().filter((n) => u.activations[n.id]);
    const prs = prsForUpgrade(u);
    const t = await getTranslations("Upgrades");
    return (<>
      <p className="mt-8 text-sm">
        <Link href="/upgrades/" className="text-muted-foreground hover:text-accent">
          {t("all")}
        </Link>
      </p>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight">{u.name}</h1>
        {u.code.toUpperCase() !== u.name.toUpperCase() && <span className="font-mono text-sm text-faint">{u.code}</span>}
        {u.status === "proposed" && <StatusBadge status={u.status}/>}
      </div>
      <div className="mb-5 mt-3">
        <UpgradeActivations upgrade={u} networks={networks}/>
      </div>
      <p className="mb-8 max-w-[52rem] text-muted-foreground">{labels(await getTranslations("Data")).upgradeSummary(u.id, u.summary)}</p>

      <section className="mb-8">
        <h2 className="mb-3 text-base font-semibold tracking-tight">
          {t("included")} <span className="font-normal text-faint">({docs.length})</span>
        </h2>
        <UpgradeZipTable docs={docs}/>
      </section>

      {prs.length > 0 && (<section className="mb-8">
          <h2 className="mb-3 text-base font-semibold tracking-tight">
            {t("openPrs")} <span className="font-normal text-faint">({prs.length})</span>
          </h2>
          <div className="max-w-[52rem]">
            <Table className="border-t border-border-subtle">
              <TableBody>
                {prs.map((pr) => {
                    const href = `${prBaseHref(pr)}/`;
                    return (<TableRow key={`${pr.source ?? ""}${pr.number}`}>
                    <TableCell className="w-px whitespace-nowrap pl-0 pr-4 font-mono tabular-nums text-muted-foreground max-sm:py-3">
                      <Link href={href} className="hover:text-accent">#{pr.number}</Link>
                    </TableCell>
                    <TableCell className="pr-0 max-sm:py-3">
                      <Link href={href} className="hover:text-accent">{pr.title}</Link>
                    </TableCell>
                  </TableRow>);
                })}
              </TableBody>
            </Table>
          </div>
        </section>)}

    </>);
}
