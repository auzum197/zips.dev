"use client";
import { usePathname } from "next/navigation";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { localeOfPath, type Locale } from "./config";

const PathnameContext = createContext<string | null>(null);
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export function usePagePathname(): string {
    const fromProvider = useContext(PathnameContext);
    const fromRouter = usePathname();
    return fromProvider ?? fromRouter;
}

export default function I18nProvider({ messages, children }: {
    messages: Record<Locale, AbstractIntlMessages>;
    children: ReactNode;
}) {
    const routerPathname = usePathname();
    const [ssrPathname] = useState(() =>
        typeof document === "undefined"
            ? routerPathname
            : (document.querySelector<HTMLMetaElement>('meta[name="ssr-pathname"]')?.content ?? routerPathname)
    );
    const [hydrated, setHydrated] = useState(() => typeof document !== "undefined" && ssrPathname === routerPathname);
    useIsomorphicLayoutEffect(() => {
        if (!hydrated)
            setHydrated(true);
    }, [hydrated]);
    const pathname = hydrated ? routerPathname : ssrPathname;
    const locale = localeOfPath(pathname);
    useEffect(() => {
        document.documentElement.lang = locale;
    }, [locale]);
    return (<PathnameContext.Provider value={pathname}>
      <meta name="ssr-pathname" content={ssrPathname}/>
      <NextIntlClientProvider locale={locale} messages={messages[locale]} timeZone="UTC">
        {children}
      </NextIntlClientProvider>
    </PathnameContext.Provider>);
}
