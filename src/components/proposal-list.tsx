import { useLocale, useTranslations } from "next-intl";
import Link from "@/i18n/link";
import GithubAuthor from "@/components/github-author";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dateSlice, shortDate } from "@/lib/date";
import { getExternalSource, localPreviewTitle, prBaseHref, prPreviews } from "@/lib/data";
import type { NewProposal } from "@/lib/types";
function ProposalRow({ p }: {
    p: NewProposal;
}) {
    const t = useTranslations("Common");
    const locale = useLocale();
    const pr = p.pr;
    const preview = prPreviews(pr).find((pv) => pv.slug === p.slug) ?? null;
    const title = preview ? localPreviewTitle(pr, preview, locale) : pr.title;
    const href = preview ? `${prBaseHref(pr)}/${preview.slug}/` : pr.url;
    const source = pr.source ? getExternalSource(pr.source) : undefined;
    const iso = dateSlice(pr.updatedAt);
    const label = shortDate(pr.updatedAt, locale);
    return (<TableRow>
      <TableCell className="pl-0 max-sm:py-3 max-sm:pr-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <Link href={href} className="font-medium leading-snug text-foreground transition-colors hover:text-accent">
            {title}
          </Link>
          {source && (<Badge variant="secondary" title={t("watchedFrom", { repo: source.repo })}>
              {source.label}
            </Badge>)}
        </div>
        <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 sm:hidden">
          <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <GithubAuthor author={pr.author} fallback={t("unknown")} className="text-xs text-muted-foreground"/>
            {p.kind === "zip" && (<span className="font-mono text-xs text-accent tabular-nums">
                ZIP {p.number}
              </span>)}
          </span>
          {iso && label && (<time dateTime={iso} title={iso} className="text-xs text-faint/75 tabular-nums whitespace-nowrap">
              {label}
            </time>)}
        </div>
      </TableCell>
      <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums max-sm:hidden">
        {p.kind === "zip" ? (<span className="text-accent">{p.number}</span>) : (<span className="text-faint/60">-</span>)}
      </TableCell>
      <TableCell className="whitespace-nowrap text-[0.8125rem] text-muted-foreground max-sm:hidden">
        <GithubAuthor author={pr.author} fallback={t("unknown")}/>
      </TableCell>
      <TableCell className="pr-0 text-right whitespace-nowrap max-sm:hidden">
        {iso && label ? (<time dateTime={iso} title={iso} className="text-xs text-faint/75 tabular-nums">
            {label}
          </time>) : null}
      </TableCell>
    </TableRow>);
}
export default function ProposalList({ items }: {
    items: NewProposal[];
}) {
    const th = useTranslations("Table");
    return (<Table>
      <TableHeader className="max-sm:hidden">
        <TableRow className="hover:bg-transparent">
          <TableHead scope="col" className="pl-0">{th("title")}</TableHead>
          <TableHead scope="col" className="w-24 max-sm:hidden">{th("zip")}</TableHead>
          <TableHead scope="col" className="w-36 max-sm:hidden">{th("author")}</TableHead>
          <TableHead scope="col" className="w-24 pr-0 text-right max-sm:hidden">{th("updated")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((p) => (<ProposalRow key={`${p.pr.repo}-${p.pr.number}-${p.slug}`} p={p}/>))}
      </TableBody>
    </Table>);
}
