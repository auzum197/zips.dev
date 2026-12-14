import type { Metadata } from "next";
import { ogMetadata } from "@/lib/og";
import { getTranslations } from "next-intl/server";
import Link from "@/i18n/link";
import { notFound } from "next/navigation";
import { labels } from "@/i18n/labels";
import StatusBadge from "@/components/status-badge";
import UpgradeZipTable from "@/components/upgrade-zip-table";
import UpgradeActivations from "@/components/upgrade-activations";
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
    // "Overwinter (NU1)" reads well; "NU7 (NU7)" does not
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
    const deployed = docs.filter((d) => d.title.startsWith("Deployment of") && d.href);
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
        {/* the code only when it is not the name: Overwinter is NU1 */}
        {u.code.toUpperCase() !== u.name.toUpperCase() && <span className="font-mono text-sm text-faint">{u.code}</span>}
        {u.status === "proposed" && <StatusBadge status={u.status}/>}
      </div>
      <dl className="mb-4 mt-2 grid w-fit grid-cols-[auto_auto_auto] gap-x-6 gap-y-0.5 text-sm">
        <UpgradeActivations upgrade={u} networks={networks}/>
        {deployed.length > 0 && (<div className="col-span-3 grid grid-cols-subgrid">
            <dt className="text-muted-foreground">{t("deployment")}</dt>
            <dd className="col-span-2 flex flex-wrap gap-x-3">
              {deployed.map((d) => (<Link key={d.key} href={d.href!} className="underline underline-offset-2 hover:text-accent">
                  ZIP {d.number}
                </Link>))}
            </dd>
          </div>)}
      </dl>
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
          <ul className="max-w-[52rem] divide-y divide-border-subtle border-y border-border-subtle text-sm">
            {prs.map((pr) => (<li key={`${pr.source ?? ""}${pr.number}`}>
                <Link href={`${prBaseHref(pr)}/`} className="group flex items-baseline gap-3 py-2">
                  <span className="w-14 shrink-0 font-mono tabular-nums text-muted-foreground group-hover:text-accent">#{pr.number}</span>
                  <span className="min-w-0 group-hover:text-accent">{pr.title}</span>
                </Link>
              </li>))}
          </ul>
        </section>)}

    </>);
}
