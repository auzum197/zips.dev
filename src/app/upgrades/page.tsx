import { ogMetadata } from "@/lib/og";
import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import UpgradeTimeline, { type ZipLink } from "@/components/upgrade-timeline";
import PageHeader from "@/components/page-header";
import { getNetworks, getUpgradeDocs, getUpgrades } from "@/lib/data";
export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("Upgrades");
    return ogMetadata({ title: t("title"), path: "/upgrades/", card: "upgrades" });
}
export default function UpgradesPage() {
    const t = useTranslations("Upgrades");
    const upgrades = getUpgrades();
    const zips: Record<string, ZipLink[]> = {};
    for (const u of upgrades) {
        zips[u.id] = getUpgradeDocs(u).map((d) => ({
            label: d.number !== null ? String(d.number) : d.key.replace(/^draft-/, ""),
            href: d.href,
            title: d.title,
        }));
    }
    return (<>
      <PageHeader title={t("title")}/>
      <UpgradeTimeline upgrades={upgrades} networks={getNetworks()} zips={zips}/>
    </>);
}
