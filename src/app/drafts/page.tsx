import { ogMetadata } from "@/lib/og";
import type { Metadata } from "next";
import { useLocale, useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import Link from "@/i18n/link";
import { useLabels } from "@/i18n/labels";
import GithubAuthor from "@/components/github-author";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import DraftsTable from "@/components/drafts-table";
import PageHeader from "@/components/page-header";
import StatusBadge from "@/components/status-badge";
import { dateSlice, shortDate } from "@/lib/date";
import { getDrafts, getExternalPrs, getExternalSource, prPreviews, previewCategory } from "@/lib/data";
import { statusGroup, type PrMeta, type PrPreview } from "@/lib/types";
export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("Drafts");
    return ogMetadata({ title: t("title"), path: "/drafts/", card: "drafts" });
}
export default function DraftsPage() {
    const t = useTranslations("Drafts");
    const tc = useTranslations("Common");
    const th = useTranslations("Table");
    const tp = useTranslations("Preview");
    const locale = useLocale();
    const label = useLabels();
    const drafts = [...getDrafts()].sort((a, b) => a.slug.localeCompare(b.slug));
    const sourceLabel = (id: string | null) => (id ? getExternalSource(id)?.label : undefined);
    const externalDrafts = getExternalPrs()
        .flatMap((pr) => prPreviews(pr).map((pv) => ({ pr, pv })))
        .filter(({ pv }) => pv.slug.startsWith("draft-"))
        .filter(({ pv }) => !drafts.some((d) => d.slug === pv.slug))
        .sort((a, b) => b.pr.updatedAt.localeCompare(a.pr.updatedAt));
    return (<>
      <div className="flex items-end justify-between gap-4">
        <PageHeader title={t("title")}/>
        <Link href="/preview/" className="group flex h-8 items-center gap-2 rounded-md border border-dashed border-input px-3 text-xs font-medium whitespace-nowrap text-foreground transition-[border-color,background-color,scale] duration-150 hover:border-accent hover:bg-accent-soft hover:no-underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-[0.97]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 text-muted-foreground transition-colors duration-150 group-hover:text-accent" aria-hidden>
            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12"/>
            <circle cx="12" cy="12" r="3"/>
          </svg>
          {tp("entry")}
        </Link>
      </div>

      {externalDrafts.length > 0 && (<section className="mt-10">
          <h2 className="mb-3 text-lg font-semibold tracking-tight">
            {t("watchedTitle")}
          </h2>
          <Table>
            <TableHeader className="max-sm:hidden">
              <TableRow className="hover:bg-transparent">
                <TableHead scope="col" className="pl-0">{th("title")}</TableHead>
                <TableHead scope="col" className="w-56 max-sm:hidden">{th("author")}</TableHead>
                <TableHead scope="col" className="w-48 max-sm:hidden">{th("category")}</TableHead>
                <TableHead scope="col" className="w-28 pr-0 text-right max-sm:hidden">{th("date")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {externalDrafts.map(({ pr, pv }: {
            pr: PrMeta;
            pv: PrPreview;
        }) => {
            const group = statusGroup(pv.status);
            const iso = dateSlice(pr.updatedAt);
            const dateLabel = shortDate(pr.updatedAt, locale);
            const rawCategory = previewCategory(pr, pv);
            const category = rawCategory ? label.category(rawCategory) : null;
            return (<TableRow key={`${pr.repo}-${pr.number}-${pv.slug}`}>
                    <TableCell className="pl-0 max-sm:py-3 max-sm:pr-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <Link href={`/external/${pr.source}/${pr.number}/${pv.slug}/`} className="font-medium leading-snug text-foreground transition-colors hover:text-accent">
                          {pv.title}
                        </Link>
                        {group !== "draft" && <StatusBadge status={pv.status} group={group}/>}
                        <Badge variant="secondary" title={tc("watchedFrom", { repo: pr.repo })}>
                          {sourceLabel(pr.source)}
                        </Badge>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 sm:hidden">
                        <GithubAuthor author={pr.author} fallback={tc("unknown")} className="text-xs text-muted-foreground"/>
                        {iso && dateLabel && (<time dateTime={iso} title={iso} className="text-xs text-faint/75 tabular-nums whitespace-nowrap">
                            {dateLabel}
                          </time>)}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-[0.8125rem] text-muted-foreground max-sm:hidden">
                      <GithubAuthor author={pr.author} fallback={tc("unknown")}/>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-[0.8125rem] text-muted-foreground max-sm:hidden">
                      {category}
                    </TableCell>
                    <TableCell className="pr-0 text-right whitespace-nowrap max-sm:hidden">
                      {iso && dateLabel ? (<time dateTime={iso} title={iso} className="text-xs text-faint/75 tabular-nums">
                          {dateLabel}
                        </time>) : null}
                    </TableCell>
                  </TableRow>);
        })}
            </TableBody>
          </Table>
        </section>)}

      <section className="mt-10">
        <h2 className="mb-3 text-lg font-semibold tracking-tight">{t("canonicalTitle")}</h2>
        <DraftsTable drafts={drafts}/>
      </section>
    </>);
}
