import { ogMetadata } from "@/lib/og";
import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import PrList from "@/components/pr-list";
import PageHeader from "@/components/page-header";
import { getPrError, getPrs, getZipByNumber } from "@/lib/data";
import type { PrMeta } from "@/lib/types";
export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("Prs");
    return ogMetadata({ title: t("title"), path: "/prs/", card: "prs" });
}
function byUpdatedDesc(a: PrMeta, b: PrMeta): number {
    return b.updatedAt.localeCompare(a.updatedAt);
}
export default function PrsPage() {
    const t = useTranslations("Prs");
    const tc = useTranslations("Common");
    const error = getPrError();
    const prs = getPrs().filter((p) => p.mapped).sort(byUpdatedDesc);
    const existingZipNumbers = new Set(prs
        .flatMap((p) => p.zipRefs)
        .filter((n) => getZipByNumber(n) !== undefined));
    return (<>
      <PageHeader title={t("title")}/>

      {error && (<p className="mb-6 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn">
          {tc("dataUnavailable")}
        </p>)}

      <div className="mt-8">
        <PrList prs={prs} existingZipNumbers={existingZipNumbers} showZips/>
      </div>
    </>);
}
