import type { Metadata } from "next";
import { ogMetadata } from "@/lib/og";
import { getLocale, getTranslations } from "next-intl/server";
import { DEFAULT_LOCALE } from "@/i18n/config";
import TranslationNotice from "@/components/translation-notice";
import Link from "@/i18n/link";
import { notFound } from "next/navigation";
import { dateSlice, shortDate } from "@/lib/date";
import { getExternalPr, getExternalPrsForSource, getExternalSource, getExternalSources, getPrPreviewHtml, getPrPreviewTranslation, localPreviewTitle, prPreviews } from "@/lib/data";
import GithubAuthor from "@/components/github-author";
import StatusBadge from "@/components/status-badge";
import TocSidebar from "@/components/toc-sidebar";
import ZipToc from "@/components/zip-toc";
export const dynamicParams = false;
export function generateStaticParams() {
    const out: {
        source: string;
        number: string;
        slug: string;
    }[] = [];
    for (const s of getExternalSources()) {
        for (const pr of getExternalPrsForSource(s.id)) {
            for (const pv of prPreviews(pr)) {
                if (getPrPreviewHtml(pr, pv.slug) === null)
                    continue;
                out.push({ source: s.id, number: String(pr.number), slug: pv.slug });
            }
        }
    }
    return out;
}
export async function generateMetadata({ params, }: {
    params: Promise<{
        source: string;
        number: string;
        slug: string;
    }>;
}): Promise<Metadata> {
    const { source, number, slug } = await params;
    const pr = /^\d+$/.test(number) ? getExternalPr(source, Number(number)) : undefined;
    const pv = pr ? prPreviews(pr).find((p) => p.slug === slug) : undefined;
    if (!pr || !pv)
        return {};
    const s = getExternalSource(source);
    return ogMetadata({
        title: (await getTranslations("External"))("prMetaTitle", { label: s?.label ?? source, number: pr.number, title: localPreviewTitle(pr, pv, await getLocale()) }),
        path: `/external/${source}/${number}/${slug}/`,
        card: `external-${source}`,
    });
}
export default async function ExternalPrDocPage({ params, }: {
    params: Promise<{
        source: string;
        number: string;
        slug: string;
    }>;
}) {
    const { source, number, slug } = await params;
    const pr = /^\d+$/.test(number) ? getExternalPr(source, Number(number)) : undefined;
    const s = getExternalSource(source);
    const pv = pr && s ? prPreviews(pr).find((p) => p.slug === slug) : undefined;
    if (!pr || !s || !pv)
        notFound();
    const html = getPrPreviewHtml(pr, pv.slug);
    if (!html)
        notFound();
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
            {t.rich("previewFromExternal", {
            label: s.label,
            number: pr.number,
            name: pr.author ?? tc("unknown"),
            pr: (chunks) => <Link href={`/external/${s.id}/${pr.number}/`} className="font-mono text-accent hover:underline underline-offset-2">{chunks}</Link>,
            author: () => <GithubAuthor author={pr.author} fallback={tc("unknown")} className="text-foreground"/>,
        })}
          </span>
          <a href={pr.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 transition-colors hover:text-accent">
            {tc("github")}
          </a>
        </div>

        <header className="mb-8 border-b border-border-subtle pb-4">
          <h1 className="font-display mb-3 text-[clamp(1.75rem,3vw,2.35rem)] leading-[1.2] font-semibold tracking-[-0.02em] [text-wrap:pretty]">
            {translation?.title ?? pv.title}
          </h1>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
            <StatusBadge status={pv.status}/>
            {iso && updatedLabel && (<time dateTime={iso} title={iso} className="text-xs text-faint/75 tabular-nums">
                {t("updated", { date: updatedLabel })}
              </time>)}
          </div>
          {hasToc && (<div className="min-[70rem]:hidden">
              <ZipToc headings={headings} floating/>
            </div>)}
        </header>

        <article lang={foreign && !translation ? DEFAULT_LOCALE : undefined} data-pagefind-body>
          <TranslationNotice model={translation?.model ?? null} english={`/external/${s.id}/${pr.number}/${pv.slug}/`}/>
          <div className="prose" dangerouslySetInnerHTML={{ __html: translation?.html ?? html }}/>
        </article>
      </div>
    </div>);
}
