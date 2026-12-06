"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import DocumentSkeleton from "@/components/document-skeleton";
import PreviewHeader from "@/components/preview-header";
import { Button } from "@/components/ui/button";
import { localizeHref, type Locale } from "@/i18n/config";
import { isMarkdown, renderDraft, type DraftLinks } from "@/lib/draft";
import { addDraft, useLocalDrafts } from "@/lib/local-drafts";
import { cn } from "@/lib/utils";
const hasFiles = (e: DragEvent): boolean => e.dataTransfer?.types.includes("Files") ?? false;
export default function DraftPreview({ links }: {
    links: DraftLinks;
}) {
    const t = useTranslations("Preview");
    const router = useRouter();
    const locale = useLocale() as Locale;
    const drafts = useLocalDrafts();
    const [error, setError] = useState<"unsupported" | "failed" | null>(null);
    const [refused, setRefused] = useState(0);
    const alert = useRef<HTMLParagraphElement>(null);
    useLayoutEffect(() => {
        const el = alert.current;
        if (!el || refused === 0)
            return;
        const colour = [{ opacity: 0, color: "var(--foreground)" }, { opacity: 1, offset: 0.3 }, { opacity: 1, color: "var(--destructive)" }];
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
            el.animate(colour, { duration: 200, easing: "ease" });
            return;
        }
        el.animate(colour, { duration: 300, easing: "ease" });
        el.animate([0, -3, 2.5, -1.5, 1, 0].map((x) => ({ transform: `translateX(${x}px)`, easing: "cubic-bezier(0.77, 0, 0.175, 1)" })), { duration: 300 });
    }, [refused]);
    const [busy, setBusy] = useState(false);
    const [slow, setSlow] = useState(false);
    useEffect(() => {
        if (!busy) {
            setSlow(false);
            return;
        }
        const timer = setTimeout(() => setSlow(true), 200);
        return () => clearTimeout(timer);
    }, [busy]);
    const [over, setOver] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    const latest = useRef(0);
    const open = useCallback(async (file: File) => {
        const id = ++latest.current;
        if (!isMarkdown(file.name)) {
            setBusy(false);
            setError("unsupported");
            setRefused((n) => n + 1);
            return;
        }
        setError(null);
        setBusy(true);
        try {
            const next = await renderDraft(file.name, await file.text(), links);
            if (id !== latest.current)
                return;
            const saved = await addDraft(file, next);
            if (id !== latest.current)
                return;
            router.push(localizeHref(`/preview/draft/?d=${saved}`, locale));
            return;
        }
        catch (e) {
            if (id !== latest.current)
                return;
            console.error(e);
            setError("failed");
            setRefused((n) => n + 1);
        }
        if (id === latest.current)
            setBusy(false);
    }, [links, locale, router]);
    useEffect(() => {
        let depth = 0;
        const enter = (e: DragEvent) => {
            if (!hasFiles(e))
                return;
            depth++;
            setOver(true);
        };
        const leave = (e: DragEvent) => {
            if (!hasFiles(e))
                return;
            depth = Math.max(0, depth - 1);
            if (depth === 0)
                setOver(false);
        };
        const dragOver = (e: DragEvent) => {
            if (hasFiles(e))
                e.preventDefault();
        };
        const drop = (e: DragEvent) => {
            if (!hasFiles(e))
                return;
            e.preventDefault();
            depth = 0;
            setOver(false);
            const file = e.dataTransfer?.files[0];
            if (file)
                void open(file);
        };
        const paste = (e: ClipboardEvent) => {
            const target = e.target as HTMLElement | null;
            if (target?.closest("input, textarea, select, [contenteditable]"))
                return;
            const file = e.clipboardData?.files[0];
            const text = e.clipboardData?.getData("text/plain") ?? "";
            if (!file && !text.trim())
                return;
            e.preventDefault();
            void open(file ?? new File([text], `${t("title")}.md`, { type: "text/markdown" }));
        };
        window.addEventListener("paste", paste);
        window.addEventListener("dragenter", enter);
        window.addEventListener("dragleave", leave);
        window.addEventListener("dragover", dragOver);
        window.addEventListener("drop", drop);
        return () => {
            window.removeEventListener("paste", paste);
            window.removeEventListener("dragenter", enter);
            window.removeEventListener("dragleave", leave);
            window.removeEventListener("dragover", dragOver);
            window.removeEventListener("drop", drop);
        };
    }, [open, t]);
    if (busy && slow)
        return <DocumentSkeleton />;
    return (<>
      <PreviewHeader active="new" count={drafts?.length ?? null}/>
      <div aria-busy={busy} className={cn("mt-6 flex min-h-[max(16rem,calc(100dvh-var(--header-h,3.25rem)-var(--preview-rest)))] items-center justify-center rounded-lg border border-dashed border-border p-8 transition-[border-color,background-color] duration-150 ease-[ease] [--preview-rest:19.875rem] min-[48rem]:[--preview-rest:18.0625rem]", over && "border-accent bg-accent-soft")}>
        <div className="relative text-center">
        <p className="m-0 text-[0.9375rem] text-muted-foreground">
          {t.rich("drop", {
            open: (chunks) => (<Button variant="link" disabled={busy} onClick={() => input.current?.click()} className="h-auto p-0 text-[length:inherit] font-normal active:scale-100">
                {chunks}
              </Button>),
        })}
        </p>
        <input ref={input} type="file" accept=".md" hidden onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file)
                void open(file);
        }}/>
        <p ref={alert} role="alert" className="absolute inset-x-0 top-full m-0 mt-2 text-sm whitespace-nowrap text-destructive">
          {error && t(error)}
        </p>
        </div>
      </div>
    </>);
}
