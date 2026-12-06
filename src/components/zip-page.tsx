import { useLocale } from "next-intl";
import { getCrossrefs, getMeta, getZipBySlug, getZipHtml, getZipTranslation, localTitle, prsForDraft, prsForZip, upgradeNameForZip } from "@/lib/data";
import type { ZipMeta } from "@/lib/types";
import { DEFAULT_LOCALE } from "@/i18n/config";
import MetaPanel from "@/components/meta-panel";
import TranslationNotice from "@/components/translation-notice";
import ZipDocument from "@/components/zip-document";
/** A numbered ZIP or a draft, in the language of the page. Outside English,
 *  the text is the translation when a current one exists (getZipTranslation),
 *  else the English text with a note. This reads the site's data; ZipDocument
 *  draws the page. */
export default function ZipPage({ zip }: {
    zip: ZipMeta;
}) {
    const locale = useLocale();
    const foreign = locale !== DEFAULT_LOCALE;
    const translation = foreign ? getZipTranslation(zip.slug) : null;
    const crossrefs = getCrossrefs(zip.slug);
    const related = (crossrefs?.related ?? []).map(getZipBySlug).map((z) => z && { ...z, title: localTitle(z, locale) });
    const numbered = zip.number !== null;
    const english = numbered ? `/zip/${zip.number}/` : `/drafts/${zip.slug}/`;
    return (<ZipDocument zip={zip} html={translation?.html ?? getZipHtml(zip.slug)} title={translation?.title} headings={translation?.headings} lang={foreign && !translation ? DEFAULT_LOCALE : undefined} notice={<TranslationNotice model={translation?.model ?? null} english={english}/>} panel={<MetaPanel zip={zip} prs={numbered ? prsForZip(zip.number as number) : prsForDraft(zip.slug)} upgrades={numbered ? upgradeNameForZip(zip.number as number) : undefined} crossrefs={crossrefs} related={related} commit={getMeta()}/>}/>);
}
