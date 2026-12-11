/**
 * Bundle the single Cloudflare Workers entry point.
 *
 * Text assets (client, service worker, homepage) are embedded at build time so
 * worker.js stays a self-contained ES module:
 *   - `../assets/*.{js,html}` imports load the file as a string;
 *   - `*.mjs?iife` imports bundle that module as an IIFE and load the result as
 *     a string, so page-side code can share modules with the Worker.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const textAssetPlugin = {
    name: "text-assets",
    setup(pluginBuild) {
        pluginBuild.onResolve({ filter: /^\.\.\/assets\/.*\.(js|html)$/ }, (args) => ({
            path: path.resolve(args.resolveDir, args.path),
            namespace: "text-asset"
        }));
        pluginBuild.onLoad({ filter: /.*/, namespace: "text-asset" }, (args) => ({
            contents: fs.readFileSync(args.path, "utf8"),
            loader: "text",
            watchFiles: [args.path]
        }));
        pluginBuild.onResolve({ filter: /\.mjs\?iife$/ }, (args) => ({
            path: path.resolve(args.resolveDir, args.path.replace(/\?iife$/, "")),
            namespace: "iife-asset"
        }));
        pluginBuild.onLoad({ filter: /.*/, namespace: "iife-asset" }, async (args) => {
            const result = await build({
                entryPoints: [args.path],
                bundle: true,
                write: false,
                format: "iife",
                target: "es2020",
                platform: "browser",
                minify: true,
                legalComments: "none",
                metafile: true
            });
            return {
                contents: result.outputFiles[0].text,
                loader: "text",
                watchFiles: Object.keys(result.metafile.inputs).map((p) => path.resolve(p))
            };
        });
    }
};

// Version of the rewritten-asset cache: a hash of everything that shapes a
// rewritten script or stylesheet.
const rewriteSources = [
    "src/rewrite/index.mjs",
    "src/proxy/response.mjs",
    "src/assets/worker-runtime.js",
    "src/runtime-assets.mjs"
];
const rewriteVersion = crypto
    .createHash("sha256")
    .update(rewriteSources.map((file) => fs.readFileSync(file, "utf8")).join("\0"))
    .digest("hex")
    .slice(0, 12);

await build({
    define: { __FP_REWRITE_VERSION__: JSON.stringify(rewriteVersion) },
    bundle: true,
    format: "esm",
    target: "es2022",
    platform: "neutral",
    entryPoints: ["src/index.mjs"],
    outfile: "worker.js",
    plugins: [textAssetPlugin],
    legalComments: "none",
    logLevel: "info"
});

console.log("build complete");
