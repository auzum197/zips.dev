"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import ConnectingLink from "@/components/connecting-link";
import DocumentSkeleton from "@/components/document-skeleton";
import MetaPanel from "@/components/meta-panel";
import PreviewSurface from "@/components/preview-surface";
import SharePopover from "@/components/share-popover";
import ZipDocument from "@/components/zip-document";
import { buttonVariants } from "@/components/ui/button";
import { localizeHref, type Locale } from "@/i18n/config";
import Link from "@/i18n/link";
import { renderDraft, type Draft, type DraftLinks } from "@/lib/draft";
import { getDraft } from "@/lib/drafts-store";
import { LINK_PARAM, LinkError, linkSource, loadLink, type LinkErrorKind } from "@/lib/link";
import { renderedDraft, setShared, useLocalDrafts } from "@/lib/local-drafts";
import { ShareError, receiveFile, ticketFromHash, type ShareErrorKind } from "@/lib/share";
import { cn } from "@/lib/utils";
type Problem = "failed" | ShareErrorKind | LinkErrorKind;
export default function DraftView({ links, shared = false }: {
    links: DraftLinks;
    shared?: boolean;
}) {
    const t = useTranslations("Preview");
    const router = useRouter();
    const locale = useLocale() as Locale;
    const drafts = useLocalDrafts();
    const [id, setId] = useState<string | null>(null);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [problem, setProblem] = useState<Problem | null>(null);
    const [slow, setSlow] = useState(false);
    const [linked, setLinked] = useState(false);
    const received = useRef<string | null>(null);
    useEffect(() => {
        if (shared)
            return;
        const query = new URLSearchParams(location.search);
        const wanted = query.get("d");
        const link = wanted ? null : query.get(LINK_PARAM);
        if (link) {
            let current = true;
            setLinked(true);
            void (async () => {
                try {
                    const next = await loadLink(linkSource(link), links);
                    if (current)
                        setDraft(next);
                }
                catch (e) {
                    if (!current)
                        return;
                    console.error(e);
                    setProblem(e instanceof LinkError ? e.kind : "failed");
                }
            })();
            return () => {
                current = false;
            };
        }
        if (!wanted) {
            router.replace(localizeHref("/preview/", locale));
            return;
        }
        setId(wanted);
        const ready = renderedDraft(wanted);
        if (ready) {
            setDraft(ready);
            return;
        }
        let current = true;
        void (async () => {
            try {
                const record = await getDraft(wanted);
                if (!current)
                    return;
                if (!record) {
                    router.replace(localizeHref("/preview/files/", locale));
                    return;
                }
                const next = await renderDraft(record.name, new TextDecoder().decode(record.data), links);
                if (current)
                    setDraft(next);
            }
            catch (e) {
                console.error(e);
                if (current)
                    setProblem("failed");
            }
        })();
        return () => {
            current = false;
        };
    }, [shared, links, locale, router]);
    useEffect(() => {
        if (!shared)
            return;
        let run = 0;
        const receive = async () => {
            const ticket = ticketFromHash(location.hash);
            if (!ticket || ticket === received.current)
                return;
            received.current = ticket;
            const mine = ++run;
            setDraft(null);
            setProblem(null);
            try {
                const file = await receiveFile(ticket);
                const next = await renderDraft(file.name, await file.text(), links);
                if (mine === run)
                    setDraft(next);
            }
            catch (e) {
                if (mine !== run)
                    return;
                console.error(e);
                received.current = null;
                setProblem(e instanceof ShareError ? e.kind : "failed");
            }
        };
        void receive();
        window.addEventListener("hashchange", receive);
        return () => {
            run++;
            window.removeEventListener("hashchange", receive);
        };
    }, [shared, links]);
    useEffect(() => {
        if (draft || problem || shared)
            return;
        const timer = setTimeout(() => setSlow(true), 200);
        return () => clearTimeout(timer);
    }, [draft, problem, shared]);
    const page = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const el = page.current;
        if (!el || !draft)
            return;
        if (matchMedia("(prefers-reduced-motion: reduce)").matches)
            el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease" });
        else
            el.animate([{ opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)" }], { duration: 420, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
    }, [draft]);
    const row = drafts?.find((d) => d.id === id);
    const start = shared ? (<Link href="/" className="pl-2.5 font-mono text-base font-semibold tracking-tight text-foreground hover:text-accent hover:no-underline">
        zip<span className="text-accent">reader</span>
      </Link>) : (<Link href={linked ? "/preview/" : "/preview/files/"} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "gap-1 pl-2 text-muted-foreground hover:no-underline")}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m15 18-6-6 6-6"/>
        </svg>
        {t("title")}
      </Link>);
    return (<PreviewSurface start={start} name={row?.name ?? draft?.zip.filename ?? ""} enter={shared ? "fade" : "compact"} actions={row && <SharePopover shared={row.shared} busy={row.busy} failed={row.failed} link={row.link} onToggle={(on) => void setShared(row.id, on)}/>}>
      {draft ? (<div ref={page}>
          <ZipDocument zip={draft.zip} html={draft.html} titlePrefix={t("titlePrefix")} panel={<MetaPanel zip={draft.zip} prs={[]} crossrefs={null}/>}/>
        </div>) : problem ? (<p role="alert" className="m-0 grid min-h-[60dvh] place-items-center text-[0.9375rem] text-destructive">{t(problem)}</p>) : shared ? (<ConnectingLink label={t("connecting")} className="min-h-[60dvh]"/>) : slow ? <DocumentSkeleton /> : null}
    </PreviewSurface>);
}
