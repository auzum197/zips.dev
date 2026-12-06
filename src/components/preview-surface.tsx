"use client";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import ThemeToggle from "@/components/theme-toggle";
import ZenToggle from "@/components/zen-toggle";
const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";
export default function PreviewSurface({ start, name, actions, enter = "compact", children }: {
    start: ReactNode;
    name: string;
    actions?: ReactNode;
    enter?: "compact" | "fade";
    children: ReactNode;
}) {
    const sheet = useRef<HTMLDivElement>(null);
    const bar = useRef<HTMLDivElement>(null);
    const content = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const root = document.documentElement;
        root.classList.add("surface");
        return () => root.classList.remove("surface");
    }, []);
    useLayoutEffect(() => {
        const fade = [{ opacity: 0 }, { opacity: 1 }];
        if (enter === "fade" || matchMedia("(prefers-reduced-motion: reduce)").matches) {
            bar.current?.animate(fade, { duration: 200, easing: "ease-out" });
            return;
        }
        const compact = { duration: 380, easing: EASE };
        sheet.current?.animate([
            { top: "0px", left: "0px", right: "0px", bottom: "0px", borderRadius: "0px" },
            { top: "16px", left: "16px", right: "16px", bottom: "16px", borderRadius: "18px" },
        ], compact);
        bar.current?.animate([
            { top: "0px", left: "0px", right: "0px", borderTopLeftRadius: "0px", borderTopRightRadius: "0px" },
            { top: "16px", left: "16px", right: "16px", borderTopLeftRadius: "18px", borderTopRightRadius: "18px" },
        ], compact);
        bar.current?.animate(fade, { duration: 200, easing: "ease-out" });
        const el = content.current;
        if (!el)
            return;
        el.style.transformOrigin = `50% ${Math.round(innerHeight / 2 + scrollY)}px`;
        el.animate([{ transform: `scale(${innerWidth / (innerWidth - 32)})` }, { transform: "scale(1)" }], compact);
    }, [enter]);
    return (<>
      <div ref={sheet} aria-hidden className="pointer-events-none fixed inset-4 z-[45] rounded-[18px] shadow-[0_1px_3px_rgb(0_0_0/0.12),0_10px_30px_rgb(0_0_0/0.14),0_0_0_100vmax_var(--surface-ground),inset_0_0_0_1px_var(--border)]"/>
      <div ref={bar} className="fixed inset-x-4 top-4 z-[44] flex h-11 items-center gap-3 rounded-t-[18px] border-b border-border-subtle bg-background pr-2 pl-2.5 text-sm zen:border-transparent zen:bg-transparent">
        {start}
        <span className="h-5 w-px shrink-0 bg-border"/>
        <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">{name}</span>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {actions && <>
            {actions}
            <span className="mx-1 h-5 w-px bg-border"/>
          </>}
          <ThemeToggle />
          <ZenToggle />
        </div>
      </div>
      <div ref={content} className="px-1.5 pt-2 pb-4">{children}</div>
    </>);
}
