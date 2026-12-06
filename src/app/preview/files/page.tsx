import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import PreviewFiles from "@/components/preview-files";
import { ogMetadata } from "@/lib/og";
export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("Preview");
    return ogMetadata({ title: t("title"), path: "/preview/files/" });
}
export default function PreviewFilesPage() {
    return <PreviewFiles />;
}
