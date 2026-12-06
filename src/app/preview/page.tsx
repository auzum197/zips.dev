import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import DraftPreview from "@/components/draft-preview";
import { getLinkTargets } from "@/lib/data";
import { ogMetadata } from "@/lib/og";
export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("Preview");
    return ogMetadata({ title: t("title"), path: "/preview/" });
}
export default function PreviewPage() {
    return <DraftPreview links={getLinkTargets()}/>;
}
