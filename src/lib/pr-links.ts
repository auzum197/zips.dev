/* Site paths of a pull request and of its rendered documents. No file
 * access: client components can use this module. */
import type { PrMeta, PrPreview } from "./types";
export function prBaseHref(pr: PrMeta): string {
    return pr.source ? `/external/${pr.source}/${pr.number}` : `/prs/${pr.number}`;
}
/** "zips/zip-0316.rst" → "zip-0316" */
function previewSlug(filename: string): string {
    return filename.replace(/^.*\//, "").replace(/\.(md|rst)$/i, "");
}
/**
 * Every rendered preview of a PR's changed documents, in file-list order.
 * Falls back to the single legacy `preview` field when reading a snapshot
 * written before `previews` existed.
 */
export function prPreviews(pr: PrMeta): PrPreview[] {
    const list = pr.previews && pr.previews.length > 0
        ? pr.previews
        : pr.preview
            ? [pr.preview]
            : [];
    return list.map((p) => (p.slug ? p : { ...p, slug: previewSlug(p.filename) }));
}
/**
 * Best link for a PR's rendered preview: the specific document when one is
 * requested (or only one exists), the overview when several exist.
 */
export function prPreviewHref(pr: PrMeta, targetSlug?: string): string | null {
    const previews = prPreviews(pr);
    if (previews.length === 0)
        return null;
    const match = targetSlug ? previews.find((p) => p.slug === targetSlug) : undefined;
    if (match)
        return `${prBaseHref(pr)}/${match.slug}/`;
    return previews.length === 1 ? `${prBaseHref(pr)}/${previews[0].slug}/` : `${prBaseHref(pr)}/`;
}
