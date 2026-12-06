import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import DraftView from "@/components/draft-view";
import { getLinkTargets } from "@/lib/data";
import { ogMetadata } from "@/lib/og";
export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("Preview");
    return ogMetadata({ title: t("title"), path: "/preview/draft/" });
}
export default function PreviewDraftPage() {
    return <DraftView links={getLinkTargets()}/>;
}
