import type { Metadata } from "next";
import { ogMetadata } from "@/lib/og";
import { Fragment } from "react";
import { useLocale, useTranslations } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import Link from "@/i18n/link";
import { notFound } from "next/navigation";
import { diffToHtml } from "@/lib/diff";
import { dateSlice, shortDate } from "@/lib/date";
import { getPrByNumber, getPrs, getZipByNumber, getZipBySlug, localPreviewTitle, prPreviews } from "@/lib/data";
import { type PrMeta, type PrPreview } from "@/lib/types";
import { useLabels } from "@/i18n/labels";
import GithubAuthor from "@/components/github-author";
import StatusBadge from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
export const dynamicParams = false;
export function generateStaticParams() {
    return getPrs()
        .filter((p) => prPreviews(p).length > 0)
        .map((p) => ({ number: String(p.number) }));
}
export async function generateMetadata({ params, }: {
    params: Promise<{
        number: string;
    }>;
}): Promise<Metadata> {
    const { number } = await params;
    const pr = getPrByNumber(Number(number));
    if (!pr)
        return {};
    return ogMetadata({ title: (await getTranslations("Pr"))("metaTitle", { number: pr.number, title: pr.title }), path: `/prs/${number}/`, card: `pr-${number}` });
}
function docBase(slug: string): {
    href: string;
    label: string;
    status: string;
} | null {
    const zip = slug.match(/^zip-0*(\d{1,4})$/);
    const z = zip ? getZipByNumber(Number(zip[1])) : undefined;
    if (z && z.number !== null)
        return { href: `/zip/${z.number}/`, label: `ZIP ${z.number}`, status: z.status };
    const d = getZipBySlug(slug);
    return d
        ? {
                href: d.number !== null ? `/zip/${d.number}/` : `/drafts/${d.slug}/`,
                label: d.number !== null ? `ZIP ${d.number}` : d.slug,
                status: d.status,
            }
        : null;
}
function PreviewBadge({ pv, base }: {
    pv: PrPreview;
    base: ReturnType<typeof docBase>;
}) {
    const t = useTranslations("Common");
    const label = useLabels();
    if (base && pv.status === base.status)
        return <StatusBadge status={base.status}/>;
    return <Badge variant="warn" className="whitespace-nowrap">{t("statusChange", { status: label.status(pv.status) })}</Badge>;
}
function PreviewRow({ pr, pv, showZip, }: {
    pr: PrMeta;
    pv: PrPreview;
    showZip: boolean;
}) {
    const locale = useLocale();
    const base = docBase(pv.slug);
    const isZip = /^zip-/.test(pv.slug);
    return (<TableRow>
      {showZip && (<TableCell className="pl-0 whitespace-nowrap font-mono text-xs text-accent tabular-nums">
          {isZip ? Number(pv.slug.slice(4)) : null}
        </TableCell>)}
      <TableCell className={showZip ? undefined : "pl-0"}>
        <Link href={`/prs/${pr.number}/${pv.slug}/`} className="font-medium leading-snug text-foreground transition-colors hover:text-accent">
          {localPreviewTitle(pr, pv, locale)}
        </Link>
      </TableCell>
      <TableCell className="pr-0 text-right whitespace-nowrap">
        <PreviewBadge pv={pv} base={base}/>
      </TableCell>
    </TableRow>);
}
export default async function PrOverviewPage({ params, }: {
    params: Promise<{
        number: string;
    }>;
}) {
    const { number } = await params;
    const n = Number(number);
    const pr = /^\d+$/.test(number) ? getPrByNumber(n) : undefined;
    const previews = pr ? prPreviews(pr) : [];
    if (!pr || previews.length === 0)
        notFound();
    const diffableFiles = pr.files.filter((f) => f.patch);
    const locale = await getLocale();
    const t = await getTranslations("Pr");
    const tc = await getTranslations("Common");
    const th = await getTranslations("Table");
    const iso = dateSlice(pr.updatedAt);
    const updatedLabel = shortDate(pr.updatedAt, locale);
    const zipTargets = pr.zipRefs.map((z) => {
        const padded = `zip-${String(z).padStart(4, "0")}`;
        const base = docBase(padded);
        const preview = base ? undefined : previews.find((pv) => pv.slug === padded);
        return { key: `z${z}`, label: `ZIP ${z}`, href: base?.href ?? (preview ? `/prs/${pr.number}/${preview.slug}/` : null) };
    });
    const showZip = previews.some((pv) => /^zip-/.test(pv.slug));
    const andWord = t("and");
    return (<div className="relative mx-auto max-w-[88rem] pt-6">
      <div className="mx-auto max-w-[84ch] [--prose-measure:84ch]" data-pagefind-body>
        <header className="mb-8 border-b border-border-subtle pb-4">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <Link href="/prs/" className="text-sm text-muted-foreground transition-colors hover:text-accent">
              {t("all")}
            </Link>
            {iso && updatedLabel && (<time dateTime={iso} title={iso} className="text-xs text-faint/75 tabular-nums">
                {t("updated", { date: updatedLabel })}
              </time>)}
          </div>
          <h1 className="font-display mb-3 text-[clamp(1.75rem,3vw,2.35rem)] leading-[1.2] font-semibold tracking-[-0.02em] [text-wrap:pretty]">
            {pr.title}
          </h1>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 text-[0.875rem] text-muted-foreground">
            <span>
              {t.rich("proposedBy", {
            name: pr.author ?? tc("unknown"),
            author: () => <GithubAuthor author={pr.author} fallback={tc("unknown")} className="font-medium text-foreground"/>,
        })}
              {zipTargets.length > 0 && (<>
                  {" "}
                  {t("forTargets")}{" "}
                  {zipTargets.map((r, i) => (<Fragment key={r.key}>
                      {i > 0 && (i === zipTargets.length - 1 ? ` ${andWord} ` : ", ")}
                      {r.href ? (<Link href={r.href} className="font-mono text-[0.8125rem] text-accent hover:underline underline-offset-2">
                          {r.label}
                        </Link>) : (<span className="font-mono text-[0.8125rem] text-muted-foreground">
                          {r.label}
                        </span>)}
                    </Fragment>))}
                </>)}
            </span>
            <a href={pr.url} target="_blank" rel="noopener noreferrer" className="text-[0.8125rem] underline underline-offset-2 transition-colors hover:text-accent">
              {tc("viewOnGithub")}
            </a>
          </div>
        </header>

        <section className="mt-2">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            {t("changedDocs")}
          </h2>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {showZip && <TableHead scope="col" className="w-20 pl-0">{th("zip")}</TableHead>}
                <TableHead scope="col" className={showZip ? undefined : "pl-0"}>{th("title")}</TableHead>
                <TableHead scope="col" className="pr-0 text-right whitespace-nowrap">{th("status")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {previews.map((pv) => (<PreviewRow key={pv.slug} pr={pr} pv={pv} showZip={showZip}/>))}
            </TableBody>
          </Table>
        </section>

        {(diffableFiles.length > 0 || pr.files.length > 0) && (<section className="mt-12 border-t border-border-subtle pt-6" data-pagefind-ignore>
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {t("changes")}
            </h2>
            {pr.filesTruncated && (<p className="mb-3 text-[0.8125rem] text-warn">
                {t.rich("diffTruncated", { count: pr.changedFiles, link: (chunks) => <a href={`${pr.url}/files`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{chunks}</a> })}
              </p>)}
            {pr.files.map((f) => (<details key={f.filename} className="mb-3">
                <summary className="cursor-pointer font-mono text-xs text-muted-foreground hover:text-accent">
                  {f.filename}
                </summary>
                {f.patch ? (<div className="mt-2 overflow-x-auto rounded-md border border-border-subtle bg-code py-2 font-mono text-xs">
                    <div dangerouslySetInnerHTML={{ __html: diffToHtml(f.patch) }}/>
                  </div>) : (<p className="mt-2 text-[0.8125rem] text-muted-foreground">
                    {t.rich("diffMissing", { link: (chunks) => <a href={`${pr.url}/files`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{chunks}</a> })}
                  </p>)}
              </details>))}
          </section>)}
      </div>
    </div>);
}
