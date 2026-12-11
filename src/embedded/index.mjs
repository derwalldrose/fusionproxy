/**
 * Build-time text assets.
 *
 * esbuild loads these through scripts/build.mjs, so they stay reviewable as
 * ordinary source files while the build embeds their contents.
 */
import homePageHtml from "../assets/homepage.html";
import clientScriptBody from "../assets/client.js";
import serviceWorkerSource from "../assets/service-worker.js";
import workerRuntimeSource from "../assets/worker-runtime.js";
import jarShimSource from "../client/jar-shim.mjs?iife";

// The jar shim defines window.__pxJar, which the client script's
// document.cookie interception uses.
const clientScriptSource = jarShimSource + "\n" + clientScriptBody;

// FNV-1a of the script text: pages reference ?v=<hash>, so the script can be
// cached for a year and a deploy that changes it changes the URL.
function fnv1a(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(36);
}
const clientScriptVersion = fnv1a(clientScriptSource);

export { homePageHtml, clientScriptSource, clientScriptVersion, serviceWorkerSource, workerRuntimeSource };
