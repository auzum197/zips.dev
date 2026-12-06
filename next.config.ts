import fs from "node:fs";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

/* The preview page loads the renderer when the reader gives a file,
 * and a Shiki grammar when the document uses its language
 * (src/lib/draft.ts, src/lib/highlight.ts). There are 200+ grammars,
 * each a module that is loaded on demand. Without the two
 * settings in `webpack` below, they make every page of the site larger:
 *
 *   - The file name of each chunk that is loaded on demand is in the
 *     webpack runtime, which every page loads. All the grammars are
 *     one chunk, and the imports of the renderer have one chunk
 *     name.
 *   - webpack makes the module ids longer when there are more
 *     modules. The grammars get their ids first, from their own
 *     range, so the ids of the other modules keep their length.
 */
const irohBuild = fs.existsSync("public/iroh")
    ? fs.readdirSync("public/iroh").find((name) => fs.existsSync(`public/iroh/${name}/zipreader_iroh.js`))
    : undefined;
/* The worker that converts reStructuredText on the preview page
 * (src/lib/rst.ts); `pnpm build:rst` builds it. */
const rstBuild = fs.existsSync("public/rst")
    ? fs.readdirSync("public/rst").find((name) => fs.existsSync(`public/rst/${name}/worker.js`))
    : undefined;
const nextConfig: NextConfig = {
    output: "export",
    trailingSlash: true,
    images: { unoptimized: true },
    webpack(config, { isServer, webpack }) {
        const grammar = /[\\/]node_modules[\\/]@shikijs[\\/]langs[\\/]/;
        const cacheGroups = config.optimization?.splitChunks?.cacheGroups;
        if (!isServer && cacheGroups) {
            cacheGroups.grammars = { test: grammar, name: "grammars", chunks: "async", enforce: true, priority: 60 };
            config.plugins.push(new webpack.ids.DeterministicModuleIdsPlugin({
                maxLength: 5,
                test: (module: { nameForCondition(): string | null }) => grammar.test(module.nameForCondition() ?? ""),
            }));
        }
        return config;
    },
    env: {
        NEXT_PUBLIC_UPSTREAM_COMMIT: process.env.ZIPS_UPSTREAM_COMMIT || "unknown",
        NEXT_PUBLIC_SYNC_TIME: process.env.ZIPS_SYNC_TIME || new Date().toISOString(),
        NEXT_PUBLIC_IROH_MODULE: irohBuild ? `/iroh/${irohBuild}/zipreader_iroh.js` : "",
        NEXT_PUBLIC_RST_WORKER: rstBuild ? `/rst/${rstBuild}/worker.js` : "",
    },
};

export default withNextIntl(nextConfig);
