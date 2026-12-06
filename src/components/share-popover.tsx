"use client";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import CopyButton from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import Link from "@/i18n/link";
import { cn } from "@/lib/utils";
export default function SharePopover({ shared, busy = false, failed = false, link, onToggle }: {
    shared: boolean;
    busy?: boolean;
    failed?: boolean;
    link: string | null;
    onToggle: (shared: boolean) => void;
}) {
    const t = useTranslations("Preview");
    const [open, setOpen] = useState(false);
    const [up, setUp] = useState(false);
    const [loop, setLoop] = useState(false);
    const root = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (busy)
            setLoop(true);
    }, [busy]);
    useEffect(() => {
        if (!open)
            return;
        const down = (e: PointerEvent) => {
            if (!root.current?.contains(e.target as Node))
                setOpen(false);
        };
        const key = (e: KeyboardEvent) => {
            if (e.key === "Escape")
                setOpen(false);
        };
        document.addEventListener("pointerdown", down);
        document.addEventListener("keydown", key);
        return () => {
            document.removeEventListener("pointerdown", down);
            document.removeEventListener("keydown", key);
        };
    }, [open]);
    const on = shared && !busy;
    const label = "col-start-1 row-start-1 text-left transition-[opacity,filter] duration-200 motion-reduce:transition-none";
    const gone = "opacity-0 blur-[2px]";
    return (<div ref={root} className="relative text-foreground">
      <Button variant="ghost" size="sm" aria-expanded={open} aria-busy={busy} aria-label={on ? t("shared") : t("share")} onClick={(e) => {
            setUp(e.currentTarget.getBoundingClientRect().top > innerHeight / 2);
            setOpen((o) => !o);
        }} className={cn("gap-1.5 transition-[color,background-color,scale] duration-200", on && "bg-success-soft text-success hover:bg-success-soft hover:text-success")}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <g className={loop ? "share-send" : undefined} onAnimationIteration={() => !busy && setLoop(false)}>
            <path d="M12 2.75v11.5"/>
            <path d="m8.25 6.5 3.75-3.75 3.75 3.75"/>
          </g>
          <path d="M8.5 9.5H7.25a2.5 2.5 0 0 0-2.5 2.5v6.75a2.5 2.5 0 0 0 2.5 2.5h9.5a2.5 2.5 0 0 0 2.5-2.5V12a2.5 2.5 0 0 0-2.5-2.5H15.5"/>
        </svg>
        <span aria-hidden className="grid">
          <span className={cn(label, on && gone)}>{t("share")}</span>
          <span className={cn(label, !on && gone)}>{t("shared")}</span>
        </span>
      </Button>
      {open && (<div role="dialog" aria-label={t("share")} className={cn("absolute right-0 z-50 w-[22rem] max-w-[calc(100vw-3rem)] rounded-lg border border-border bg-card p-3 text-sm shadow-lg transition-[opacity,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none starting:scale-[0.97] starting:opacity-0", up ? "bottom-full mb-2 origin-bottom-right" : "top-full mt-2 origin-top-right")}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="m-0 font-medium">{t("link")}</p>
              <p role={failed ? "alert" : "status"} className={cn("m-0 text-xs", failed ? "text-destructive" : "text-muted-foreground")}>
                {failed ? t("offline") : busy ? t("connecting") : ""}
              </p>
            </div>
            <Switch checked={shared} disabled={busy} onCheckedChange={onToggle} aria-label={t("shared")}/>
          </div>
          {link !== null && (<div className="mt-3 flex items-center gap-1">
              <Input readOnly value={link} aria-label={t("link")} onFocus={(e) => e.target.select()} className="h-8 font-mono text-xs"/>
              <CopyButton text={link} label={t("copy")} copiedLabel={t("copied")}/>
            </div>)}
          <div className="mt-3 border-t border-border-subtle pt-2">
            <Link href="/preview/files/" className="text-xs text-accent hover:underline">{t("tabFiles")}</Link>
          </div>
        </div>)}
    </div>);
}
