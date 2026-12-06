/* The syntax highlighting of `src/lib/render.ts` that the sync uses: Shiki
 * with every language loaded. Needs Node; a browser uses
 * `src/lib/highlight.ts`, which gives the same HTML. */
import rehypeShiki from "@shikijs/rehype";
import type { Pluggable } from "unified";
import { CODE_THEMES } from "../src/lib/render";

export const shikiAll: Pluggable = [rehypeShiki, { themes: CODE_THEMES, defaultColor: false }];
