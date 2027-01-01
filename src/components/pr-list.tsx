import Link from "@/i18n/link";
import { useLocale, useTranslations } from "next-intl";
import GithubAuthor from "@/components/github-author";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dateSlice, shortDate } from "@/lib/date";
import { getZipByNumber, getZipBySlug, prBaseHref, prPreviewHref, prPreviews } from "@/lib/data";
import type { PrMeta } from "@/lib/types";
function ZipRefs({ pr, existingZipNumbers, prefixed = false, }: {
    pr: PrMeta;
    existingZipNumbers: Set<number>;
    prefixed?: boolean;
}) {
    if (pr.zipRefs.length === 0)
        return null;
    const previews = prPreviews(pr);
    return (<span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 font-mono text-xs tabular-nums">
      {pr.zipRefs.map((n) => {
            const padded = `zip-${String(n).padStart(4, "0")}`;
            const zip = getZipByNumber(n);
            const draft = zip || existingZipNumbers.has(n)
                ? undefined
                : getZipBySlug(padded);
            const preview = zip || draft ? undefined : previews.find((pv) => pv.slug === padded);
            const href = zip ? `/zip/${n}/` : draft ? `/drafts/${draft.slug}/` : preview ? `${prBaseHref(pr)}/${preview.slug}/` : null;
            const label = prefixed ? `ZIP ${n}` : String(n);
            return href ? (<Link key={n} href={href} className="text-accent hover:underline">
                {label}
              </Link>) : (<span key={n} className="text-muted-foreground">
                {label}
              </span>);
        })}
    </span>);
}
function PrRow({ pr, existingZipNumbers, showZips, }: {
    pr: PrMeta;
    existingZipNumbers: Set<number>;
    showZips: boolean;
}) {
    const t = useTranslations("Common");
    const locale = useLocale();
    const href = prPreviewHref(pr);
    const key = `${pr.repo}-${pr.number}`;
    const iso = dateSlice(pr.updatedAt);
    const label = shortDate(pr.updatedAt, locale);
    return (<TableRow id={`pr-${key}`} className="scroll-mt-[calc(var(--jump-top)+4.5rem)] [&:target]:bg-muted">
      <TableCell className="pl-0 max-sm:py-3 max-sm:pr-0">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <Link href={href ?? pr.url} className="font-medium leading-snug text-foreground transition-colors hover:text-accent">
            {pr.title}
          </Link>
          {pr.claimed && (<span className="shrink-0 font-mono text-xs text-purple">{t("claimed")}</span>)}
        </div>
        <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 sm:hidden">
          <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <GithubAuthor author={pr.author} fallback={t("unknown")} className="text-xs text-muted-foreground"/>
            {showZips && <ZipRefs pr={pr} existingZipNumbers={existingZipNumbers} prefixed/>}
          </span>
          {iso && label && (<time dateTime={iso} title={iso} className="text-xs text-faint/75 tabular-nums whitespace-nowrap">
              {label}
            </time>)}
        </div>
      </TableCell>
      {showZips && (<TableCell className="max-sm:hidden">
          {pr.zipRefs.length > 0 ? (<ZipRefs pr={pr} existingZipNumbers={existingZipNumbers}/>) : (<span className="font-mono text-xs text-faint/60">-</span>)}
        </TableCell>)}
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
export default function PrList({ prs, existingZipNumbers = [], showZips, }: {
    prs: PrMeta[];
    existingZipNumbers?: Iterable<number>;
    showZips?: boolean;
}) {
    const th = useTranslations("Table");
    const existing = existingZipNumbers instanceof Set
        ? existingZipNumbers
        : new Set(existingZipNumbers);
    const withZips = showZips ?? prs.some((pr) => pr.zipRefs.length > 0);
    return (<Table>
      <TableHeader className="max-sm:hidden">
        <TableRow className="hover:bg-transparent">
          <TableHead scope="col" className="pl-0">{th("title")}</TableHead>
          {withZips && (<TableHead scope="col" className="w-36 max-sm:hidden">{th("zips")}</TableHead>)}
          <TableHead scope="col" className="w-36 max-sm:hidden">{th("author")}</TableHead>
          <TableHead scope="col" className="w-24 pr-0 text-right max-sm:hidden">{th("updated")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {prs.map((pr) => (<PrRow key={`${pr.repo}-${pr.number}`} pr={pr} existingZipNumbers={existing} showZips={withZips}/>))}
      </TableBody>
    </Table>);
}
