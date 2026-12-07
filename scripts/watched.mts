/* A watched third-party pull request (data/sources.yaml) shows a document
 * until zcash/zips has the same document: merged, or in an open pull
 * request. From then on the site shows the zcash/zips version only.
 *
 * The file name alone does not say that two documents are the same, so the
 * sync compares the data of the pull requests. */

/** ZIP and draft documents: `zips/zip-0200.rst`, `zips/draft-x.md`. */
export const DOC_RE = /^(?:zips\/)?(zip-\d{4}|draft-[a-z0-9-]+)\.(md|rst)$/i;

export const docSlug = (filename: string): string => filename.replace(/^.*\//, "").replace(/\.(md|rst)$/i, "");

/** A document of a watched pull request. */
export interface WatchedFile {
    filename: string;
    status: string;
    /** Git blob id of the file at the head of the pull request. */
    sha?: string;
    /** `Title:` header of the document. */
    title?: string;
}

/** A document that zcash/zips has. */
export interface UpstreamDoc {
    /** "zcash/zips" for a merged document, "zcash/zips#1600" for a pull request. */
    where: string;
    slug: string;
    sha?: string;
    title?: string;
    /** The repository that the pull request comes from; none for a merged document. */
    headRepo?: string | null;
}

export type Match =
    /** zcash/zips has this document: the site does not show the watched one. */
    | { same: true; by: string; reason: "same content" | "same repository" | "same title" }
    /** zcash/zips has a document with this name, and no data says that it is the same one. */
    | { same: false; by: string };

const norm = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, " ");

/** Find the zcash/zips version of a document that a watched pull request
 *  adds. `origins` are the repositories of the watched pull request (its
 *  base and its head). In order:
 *
 *    1. the same git blob: the same content, also under a different name;
 *    2. the same name, in a zcash/zips pull request from one of `origins`;
 *    3. the same name and the same `Title:` header.
 *
 *  A document that the watched pull request changes is a proposal about an
 *  existing document: it has no match. */
export function matchUpstream(file: WatchedFile, origins: Array<string | null>, upstream: UpstreamDoc[]): Match | null {
    if (file.status !== "added" || !DOC_RE.test(file.filename))
        return null;
    const content = file.sha ? upstream.find((u) => u.sha === file.sha) : undefined;
    if (content)
        return { same: true, by: content.where, reason: "same content" };
    const slug = docSlug(file.filename).toLowerCase();
    const named = upstream.filter((u) => u.slug.toLowerCase() === slug);
    const repo = named.find((u) => u.headRepo && origins.includes(u.headRepo));
    if (repo)
        return { same: true, by: repo.where, reason: "same repository" };
    const title = file.title ? named.find((u) => u.title && norm(u.title) === norm(file.title as string)) : undefined;
    if (title)
        return { same: true, by: title.where, reason: "same title" };
    return named.length > 0 ? { same: false, by: named[0].where } : null;
}

/** True when a pull request has no document left to show. */
export const noDocumentLeft = (kept: Array<{ filename: string; status: string }>): boolean =>
    !kept.some((f) => f.status !== "removed" && DOC_RE.test(f.filename));

/** The files of a watched pull request that its entry shows. An entry with
 *  `files` in data/sources.yaml shows those files only: a stacked pull
 *  request also has the documents of the pull request below it. */
export const entryFiles = <T extends { filename: string }>(files: T[], only?: string[]): T[] =>
    only ? files.filter((f) => only.includes(f.filename)) : files;
