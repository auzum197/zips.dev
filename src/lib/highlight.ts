/* The syntax highlighting of `render.ts` for a browser.
 *
 * `scripts/render-shiki.mts`, which the sync uses, loads every language of
 * Shiki. In a browser each grammar is a download, so this plugin loads only
 * the languages that the code blocks of the document name. The engine, the
 * themes and the grammars are the same, and so is the HTML. A block in a
 * language that Shiki does not have stays as it is.
 *
 * This module does not import "shiki" or "@shikijs/rehype": they refer to
 * every theme and language, and each one becomes a chunk of the site.
 */
import rehypeShikiFromHighlighter from "@shikijs/rehype/core";
import { createHighlighterCore, type HighlighterCore } from "shiki/core";
import { createOnigurumaEngine } from "shiki/engine/oniguruma";
import { bundledLanguages } from "shiki/langs";
import { visit } from "unist-util-visit";
import type { Root } from "hast";
import type { Pluggable } from "unified";
import { CODE_THEMES } from "./render";

let highlighter: Promise<HighlighterCore> | undefined;

function rehypeShikiUsed(): (tree: Root) => Promise<void> {
    return async (tree) => {
        const langs = new Set<keyof typeof bundledLanguages>();
        visit(tree, "element", (node) => {
            const code = node.tagName === "pre" ? node.children[0] : undefined;
            if (code?.type !== "element" || code.tagName !== "code" || !Array.isArray(code.properties.className))
                return;
            const lang = code.properties.className.find((c) => typeof c === "string" && c.startsWith("language-"));
            if (typeof lang === "string" && lang.slice(9) in bundledLanguages)
                langs.add(lang.slice(9) as keyof typeof bundledLanguages);
        });
        highlighter ??= createHighlighterCore({
            themes: [
                import(/* webpackChunkName: "renderer" */ "shiki/dist/themes/github-light-high-contrast.mjs"),
                import(/* webpackChunkName: "renderer" */ "shiki/dist/themes/github-dark-high-contrast.mjs"),
            ],
            langs: [],
            engine: createOnigurumaEngine(import(/* webpackChunkName: "renderer" */ "shiki/wasm")),
        });
        const shiki = await highlighter;
        await shiki.loadLanguage(...[...langs].map((lang) => bundledLanguages[lang]));
        await rehypeShikiFromHighlighter(shiki as Parameters<typeof rehypeShikiFromHighlighter>[0], { themes: CODE_THEMES, defaultColor: false })(tree, undefined as never, undefined as never);
    };
}

export const shikiUsed: Pluggable = rehypeShikiUsed;
