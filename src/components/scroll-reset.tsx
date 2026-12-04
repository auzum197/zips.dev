"use client";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
/** Goes to the top of the page on a path change, also when Next.js keeps the
 *  position (it does that when the top of the new page is already in view). */
export default function ScrollReset() {
    const pathname = usePathname();
    const first = useRef(true);
    useEffect(() => {
        if (first.current) {
            first.current = false;
            return;
        }
        if (window.location.hash)
            return;
        // a language switch keeps the reader on the same paragraph (lib/language.ts)
        if ("langSwitch" in document.documentElement.dataset)
            return;
        window.scrollTo({ top: 0, behavior: "instant" });
    }, [pathname]);
    return null;
}
