import { useTranslations } from "next-intl";
import Link from "@/i18n/link";
import { cn } from "@/lib/utils";
export default function PreviewHeader({ active, count }: {
    active: "new" | "files";
    count: number | null;
}) {
    const t = useTranslations("Preview");
    const nav = useTranslations("Nav");
    const tab = (on: boolean) => cn("-mb-px border-b-2 pt-1 pb-2 text-sm transition-colors duration-150 hover:no-underline", on ? "border-foreground font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground");
    return (<>
      <Link href="/drafts/" className="mt-8 -ml-2 inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground hover:no-underline">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
          <path d="m15 18-6-6 6-6"/>
        </svg>
        {nav("drafts")}
      </Link>
      <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight">{t("title")}</h1>
      <nav aria-label={t("title")} className="mt-4 flex gap-5 border-b border-border-subtle">
        <Link href="/preview/" aria-current={active === "new" ? "page" : undefined} className={tab(active === "new")}>{t("tabNew")}</Link>
        <Link href="/preview/files/" aria-current={active === "files" ? "page" : undefined} className={tab(active === "files")}>
          {t("tabFiles")}
          {count !== null && <span className="ml-1.5 font-mono text-xs text-faint tabular-nums">{count}</span>}
        </Link>
      </nav>
    </>);
}
