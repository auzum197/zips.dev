import type { ReactNode } from "react";
import { statusGroup, type ZipHeading, type ZipMeta } from "@/lib/types";
import { cn } from "@/lib/utils";
import StatusBadge from "@/components/status-badge";
import TocSidebar from "@/components/toc-sidebar";
import ZipToc from "@/components/zip-toc";
import { Badge } from "@/components/ui/badge";
import { isRevisionList } from "@/lib/zip-status";
const badgesRow = "inline-flex flex-wrap items-center gap-1.5 [&>span]:whitespace-normal";
/** The page of one document: table of contents, title, status, text and
 *  panel. It reads no site data, so it draws a published ZIP (ZipPage) and
 *  a local file (DraftPreview) the same way. */
export default function ZipDocument({ zip, html, title = zip.title, titlePrefix, headings = zip.headings, lang, notice, panel }: {
    zip: ZipMeta;
    /** The text, as `renderDocument` made it. */
    html: string;
    /** Title and headings of a translation; those of `zip` if not given. */
    title?: string;
    titlePrefix?: string;
    headings?: ZipHeading[];
    /** Language of the text, if it is not the language of the page. */
    lang?: string;
    /** Shown above the text. */
    notice?: ReactNode;
    /** The panel at the side: a MetaPanel. */
    panel?: ReactNode;
}) {
    const numbered = zip.number !== null;
    return (<div className="relative mx-auto max-w-[88rem] pt-6">
      <TocSidebar headings={headings}/>

      <article lang={lang} className="mx-auto max-w-[68ch] [--prose-measure:68ch]" data-pagefind-body>
        <header className="mb-8 border-b border-border-subtle pb-4">
          <h1 className="font-display mb-4 text-[clamp(1.75rem,3vw,2.35rem)] leading-[1.2] font-semibold tracking-[-0.02em] [text-wrap:pretty]">
            {titlePrefix}{numbered && <>ZIP {zip.number} — </>}{title}
          </h1>
          <div className={cn("mt-2.5", badgesRow)}>
            <StatusBadge status={zip.status} group={statusGroup(zip.status)}/>
            {zip.revision !== null && !isRevisionList(zip.status) && <Badge variant="outline">r{zip.revision}</Badge>}
          </div>
          <div className="min-[70rem]:hidden" data-pagefind-ignore>
            <ZipToc headings={headings} floating/>
          </div>
        </header>
        {notice}
        <div className="prose" dangerouslySetInnerHTML={{ __html: html }}/>
      </article>

      {panel}
    </div>);
}
