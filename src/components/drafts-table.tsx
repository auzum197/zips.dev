import Link from "@/i18n/link";
import { Fragment } from "react";
import { useLocale, useTranslations } from "next-intl";
import { getAuthorGithub } from "@/lib/avatars";
import { localTitle } from "@/lib/data";
import { dateSlice, shortDate } from "@/lib/date";
import { useLabels } from "@/i18n/labels";
import GithubAuthor from "@/components/github-author";
import StatusBadge from "@/components/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { statusGroup, type ZipMeta } from "@/lib/types";
function ownerName(owner: string): string {
    return owner.replace(/\s*<[^>]+>\s*$/, "").trim();
}
function DraftOwners({ owners, fallback, className, }: {
    owners: string[];
    fallback: string;
    className?: string;
}) {
    const names = owners.map(ownerName).filter(Boolean);
    if (names.length === 0)
        return <span className={className}>{fallback}</span>;
    return (<span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      {names.map((name, i) => (<Fragment key={name}>
          {i > 0 && <span className="text-faint">,</span>}
          <GithubAuthor author={getAuthorGithub(name)} label={name} fallback={name} className={className}/>
        </Fragment>))}
    </span>);
}
export default function DraftsTable({ drafts, }: {
    drafts: ZipMeta[];
}) {
    const t = useTranslations("Table");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const label = useLabels();
    return (<Table className="mb-8">
      <TableHeader className="max-sm:hidden">
        <TableRow className="hover:bg-transparent">
          <TableHead scope="col" className="pl-0">{t("title")}</TableHead>
          <TableHead scope="col" className="w-56 max-sm:hidden">{t("author")}</TableHead>
          <TableHead scope="col" className="w-48 max-sm:hidden">{t("category")}</TableHead>
          <TableHead scope="col" className="w-28 pr-0 text-right max-sm:hidden">{t("date")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {drafts.map((d) => {
            const group = statusGroup(d.status);
            const iso = dateSlice(d.created);
            const dateLabel = shortDate(d.created, locale);
            const category = label.category(d.category);
            return (<TableRow key={d.slug}>
              <TableCell className="pl-0 max-sm:py-3 max-sm:pr-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <Link href={`/drafts/${d.slug}/`} className="font-medium leading-snug text-foreground transition-colors hover:text-accent">
                    {localTitle(d, locale)}
                  </Link>
                  {group !== "draft" && <StatusBadge status={d.status} group={group}/>}
                </div>
                <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 sm:hidden">
                  <DraftOwners owners={d.owners} fallback={tc("unknown")} className="text-xs text-muted-foreground"/>
                  {iso && dateLabel && (<time dateTime={iso} title={iso} className="text-xs text-faint/75 tabular-nums whitespace-nowrap">
                      {dateLabel}
                    </time>)}
                </div>
              </TableCell>
              <TableCell className="whitespace-nowrap text-[0.8125rem] text-muted-foreground max-sm:hidden">
                <DraftOwners owners={d.owners} fallback={tc("unknown")}/>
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
    </Table>);
}
