"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
async function copyText(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    }
    catch {
        const field = document.createElement("textarea");
        field.value = text;
        field.setAttribute("readonly", "");
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.append(field);
        field.select();
        const done = document.execCommand("copy");
        field.remove();
        return done;
    }
}
export default function CopyButton({ text, label, copiedLabel, className }: {
    text: string;
    label: string;
    copiedLabel: string;
    className?: string;
}) {
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        if (!copied)
            return;
        const timer = setTimeout(() => setCopied(false), 1600);
        return () => clearTimeout(timer);
    }, [copied]);
    const move = { transitionDuration: copied ? "260ms" : "140ms", transitionTimingFunction: "cubic-bezier(0.23, 1, 0.32, 1)" };
    const part = "transition-[transform,opacity,stroke-dashoffset] motion-reduce:transition-none";
    return (<Button variant="ghost" size="icon" aria-label={label} title={copied ? copiedLabel : label} onClick={() => void copyText(text).then(setCopied)} className={cn("h-8 w-8 shrink-0 text-muted-foreground", copied && "text-success hover:text-success", className)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="overflow-visible">
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" className={part} style={{ ...move, transform: copied ? "translate(4px, 4px)" : "none", opacity: copied ? 0 : 1 }}/>
        <rect x="9" y="9" width="12" height="12" rx="2" className={part} style={{ ...move, transform: copied ? "translate(-3px, -3px) scale(0.6)" : "none", opacity: copied ? 0 : 1, transformBox: "fill-box", transformOrigin: "center" }}/>
        <path d="m5.5 12.5 4.5 4.5 8.5-9.5" pathLength={1} strokeWidth="2.25" className={part} style={{ ...move, strokeDasharray: 1, strokeDashoffset: copied ? 0 : 1, opacity: copied ? 1 : 0, transitionDelay: copied ? "90ms" : "0ms" }}/>
      </svg>
      <span aria-live="polite" className="sr-only">{copied ? copiedLabel : ""}</span>
    </Button>);
}
