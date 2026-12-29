/* A watched third-party pull request (data/sources.yaml) shows a document
 * until zcash/zips has the same document: merged, or in an open pull
 * request. From then on the site shows the zcash/zips version only.
 *
 * The file name alone does not say that two documents are the same, so the
 * sync compares the data of the pull requests. */

import { createHash } from "node:crypto";

export const DOC_RE = /^(?:zips\/)?(zip-\d{4}|draft-[a-z0-9-]+)\.(md|rst)$/i;

export const docSlug = (filename: string): string => filename.replace(/^.*\//, "").replace(/\.(md|rst)$/i, "");

export const isOpenPull = (pr: { state?: string | null }): boolean => pr.state === "open";

export const bodyHash = (body: string): string | undefined => {
    const text = body.replace(/\r\n/g, "\n").trim();
    return text ? createHash("sha256").update(text).digest("hex") : undefined;
};

export interface WatchedFile {
    filename: string;
    status: string;
    sha?: string;
    bodySha?: string;
    title?: string;
}

export interface UpstreamDoc {
    where: string;
    slug: string;
    sha?: string;
    bodySha?: string;
    title?: string;
    headRepo?: string | null;
}

export type Match =
    | { same: true; by: string; reason: "same content" | "same body" | "same repository" | "same title" }
    | { same: false; by: string };

const norm = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, " ");

export function matchUpstream(file: WatchedFile, origins: Array<string | null>, upstream: UpstreamDoc[]): Match | null {
    if (file.status !== "added" || !DOC_RE.test(file.filename))
        return null;
    const content = file.sha ? upstream.find((u) => u.sha === file.sha) : undefined;
    if (content)
        return { same: true, by: content.where, reason: "same content" };
    const body = file.bodySha ? upstream.find((u) => u.bodySha === file.bodySha) : undefined;
    if (body)
        return { same: true, by: body.where, reason: "same body" };
    const slug = docSlug(file.filename).toLowerCase();
    const named = upstream.filter((u) => u.slug.toLowerCase() === slug);
    const repo = named.find((u) => u.headRepo && origins.includes(u.headRepo));
    if (repo)
        return { same: true, by: repo.where, reason: "same repository" };
    const normalizedTitle = file.title ? norm(file.title) : "";
    const title = normalizedTitle && normalizedTitle !== "tbd"
        ? upstream.find((u) => u.title && norm(u.title) === normalizedTitle)
        : undefined;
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
