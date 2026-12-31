import type { Metadata } from "next";
import { ogMetadata } from "@/lib/og";
import { getLocale, getTranslations } from "next-intl/server";
import { DEFAULT_LOCALE } from "@/i18n/config";
import TranslationNotice from "@/components/translation-notice";
import Link from "@/i18n/link";
import { notFound } from "next/navigation";
import { dateSlice, shortDate } from "@/lib/date";
import { getPrByNumber, getPrPreviewHtml, getPrPreviewTranslation, localPreviewTitle, getPrs, getZipByNumber, getZipBySlug, prPreviews } from "@/lib/data";
import { labels } from "@/i18n/labels";
import GithubAuthor from "@/components/github-author";
import StatusBadge from "@/components/status-badge";
import TocSidebar from "@/components/toc-sidebar";
import ZipToc from "@/components/zip-toc";
import { Badge } from "@/components/ui/badge";
export const dynamicParams = false;
export function generateStaticParams() {
    const out: {
        number: string;
        slug: string;
    }[] = [];
    for (const pr of getPrs()) {
        for (const pv of prPreviews(pr)) {
            if (getPrPreviewHtml(pr, pv.slug) === null)
                continue;
            out.push({ number: String(pr.number), slug: pv.slug });
        }
    }
    return out;
}
export async function generateMetadata({ params, }: {
    params: Promise<{
        number: string;
        slug: string;
    }>;
}): Promise<Metadata> {
    const { number, slug } = await params;
    const pr = getPrByNumber(Number(number));
    const pv = pr ? prPreviews(pr).find((p) => p.slug === slug) : undefined;
    if (!pr || !pv)
        return {};
    return ogMetadata({ title: (await getTranslations("Pr"))("metaTitle", { number: pr.number, title: localPreviewTitle(pr, pv, await getLocale()) }), path: `/prs/${number}/${slug}/`, card: `pr-${number}` });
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
export default async function PrDocPage({ params, }: {
    params: Promise<{
        number: string;
        slug: string;
    }>;
}) {
    const { number, slug } = await params;
    const pr = /^\d+$/.test(number) ? getPrByNumber(Number(number)) : undefined;
    const pv = pr ? prPreviews(pr).find((p) => p.slug === slug) : undefined;
    if (!pr || !pv)
        notFound();
    const html = getPrPreviewHtml(pr, pv.slug);
    if (!html)
        notFound();
    const base = docBase(pv.slug);
    const locale = await getLocale();
    const foreign = locale !== DEFAULT_LOCALE;
    const translation = foreign ? getPrPreviewTranslation(pr, pv) : null;
    const headings = translation?.headings ?? pv.headings;
    const t = await getTranslations("Pr");
    const tc = await getTranslations("Common");
    const hasToc = headings.length > 0;
    const iso = dateSlice(pr.updatedAt);
    const updatedLabel = shortDate(pr.updatedAt, locale);
    return (<div className="relative mx-auto max-w-[88rem] pt-6">
      {hasToc && <TocSidebar headings={headings}/>}

      <div className="mx-auto max-w-[84ch] [--prose-measure:84ch]">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-lg border border-border-subtle bg-muted px-3 py-2 text-[0.8125rem] text-muted-foreground">
          <span>
            {t.rich("previewFrom", {
            number: pr.number,
            name: pr.author ?? tc("unknown"),
            pr: (chunks) => <Link href={`/prs/${pr.number}/`} className="font-mono text-accent hover:underline underline-offset-2">{chunks}</Link>,
            author: () => <GithubAuthor author={pr.author} fallback={tc("unknown")} className="text-foreground"/>,
        })}
          </span>
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {base && (<Link href={base.href} className="underline underline-offset-2 transition-colors hover:text-accent">
                {t("published", { label: base.label })}
              </Link>)}
            <a href={pr.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 transition-colors hover:text-accent">
              {tc("github")}
            </a>
          </span>
        </div>

        <header className="mb-8 border-b border-border-subtle pb-4">
          <h1 className="font-display mb-3 text-[clamp(1.75rem,3vw,2.35rem)] leading-[1.2] font-semibold tracking-[-0.02em] [text-wrap:pretty]">
            {translation?.title ?? pv.title}
          </h1>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
            {base && pv.status === base.status ? (<StatusBadge status={base.status}/>) : (<Badge variant="warn">{tc("statusChange", { status: labels(await getTranslations("Data")).status(pv.status) })}</Badge>)}
            {iso && updatedLabel && (<time dateTime={iso} title={iso} className="text-xs text-faint/75 tabular-nums">
                {t("updated", { date: updatedLabel })}
              </time>)}
          </div>
          {hasToc && (<div className="min-[70rem]:hidden">
              <ZipToc headings={headings} floating/>
            </div>)}
        </header>

        <article lang={foreign && !translation ? DEFAULT_LOCALE : undefined} data-pagefind-body>
          <TranslationNotice model={translation?.model ?? null} english={`/prs/${pr.number}/${pv.slug}/`}/>
          <div className="prose" dangerouslySetInnerHTML={{ __html: translation?.html ?? html }}/>
        </article>
      </div>
    </div>);
}
