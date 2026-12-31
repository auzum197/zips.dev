import { basename } from "node:path";

export function normalizeEol(text: string): string {
    return text.replace(/\r\n/g, "\n");
}

export function hasTextDiff(currentText: string, baseText: string | null, tracked: boolean): boolean {
    if (baseText !== null)
        return normalizeEol(currentText) !== normalizeEol(baseText);
    return tracked;
}

export function labelForDiffUri(uri: { scheme: string; path: string; query: string }, fallback: string): string {
    if (uri.scheme === "git" && uri.query) {
        try {
            const parsed = JSON.parse(uri.query) as { ref?: string };
            if (typeof parsed.ref === "string") {
                if (parsed.ref === "" || parsed.ref === "HEAD")
                    return "HEAD";
                if (parsed.ref === "~")
                    return "index";
                return /^[0-9a-f]{40}$/i.test(parsed.ref) ? parsed.ref.slice(0, 7) : parsed.ref;
            }
        }
        catch {
        }
    }
    if (uri.scheme === "file")
        return basename(uri.path) || fallback;
    return fallback;
}
