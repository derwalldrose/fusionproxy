/**
 * Edge cache for rewritten scripts and stylesheets.
 *
 * The JavaScript rewrite (location identifiers, the location guard) depends
 * only on the script's bytes, and the CSS rewrite only on the bytes, the
 * stylesheet URL and the proxy prefix. So a rewritten copy can be reused for
 * every visitor, which saves both the upstream fetch and the rewrite on
 * repeat loads; without it every script was re-downloaded and re-tokenized,
 * the main reason SiteProxy pages loaded 2-5x slower than Relay's.
 *
 * Only anonymous responses are shared: the upstream request must carry no
 * cookie or Authorization, and the response must be a 200 without Set-Cookie,
 * `private` or `no-store`.
 */

// Part of every cache key. The build sets it to a hash of the rewriter sources
// (scripts/build.mjs), so a deploy that changes how scripts are rewritten
// never serves copies made by the previous rewriter.
export const REWRITE_CACHE_VERSION = typeof __FP_REWRITE_VERSION__ !== "undefined" ? __FP_REWRITE_VERSION__ : "dev";
const DEFAULT_TTL = 3600;
const MAX_TTL = 7 * 24 * 3600;
const MAX_BYTES = 8 * 1024 * 1024;

function edgeCache() {
    try {
        return typeof caches !== "undefined" && caches.default ? caches.default : null;
    } catch {
        return null;
    }
}

export function rewriteCacheKey(targetUrl, proxyUrlPrefix, dest = "") {
    // Worker scripts get the Worker runtime prepended, so they are a separate entry.
    const variant = dest === "worker" || dest === "sharedworker" ? "w" : "s";
    return (
        "https://fusionproxy.cache/v" +
        REWRITE_CACHE_VERSION +
        variant +
        "/" +
        encodeURIComponent(proxyUrlPrefix) +
        "/" +
        encodeURIComponent(targetUrl)
    );
}

/** Is this request a candidate for the shared cache (before the upstream fetch)? */
export function isCacheableRequest(method, forwardHeaders, targetUrl) {
    if (method !== "GET") return false;
    if (forwardHeaders.has("cookie") || forwardHeaders.has("authorization") || forwardHeaders.has("range")) return false;
    const dest = (forwardHeaders.get("sec-fetch-dest") || "").toLowerCase();
    if (dest === "script" || dest === "style" || dest === "worker" || dest === "sharedworker") return true;
    try {
        return /\.(m?js|css)$/i.test(new URL(targetUrl).pathname);
    } catch {
        return false;
    }
}

export async function lookupRewritten(key) {
    const cache = edgeCache();
    if (!cache) return null;
    try {
        const hit = await cache.match(key);
        if (!hit) return null;
        const headers = new Headers(hit.headers);
        headers.set("x-fusionproxy-cache", "HIT");
        // Restore the cache policy the browser saw on the original response.
        if (headers.has("x-fusionproxy-browser-cache")) {
            const browserPolicy = headers.get("x-fusionproxy-browser-cache");
            headers.delete("x-fusionproxy-browser-cache");
            if (browserPolicy) headers.set("cache-control", browserPolicy);
            else headers.delete("cache-control");
        }
        return new Response(hit.body, { status: hit.status, headers });
    } catch {
        return null;
    }
}

function sharedTtl(upstreamHeaders) {
    const cc = (upstreamHeaders.get("cache-control") || "").toLowerCase();
    if (/\b(private|no-store)\b/.test(cc)) return 0;
    const m = cc.match(/\bs-maxage=(\d+)/) || cc.match(/\bmax-age=(\d+)/);
    if (m) return Math.min(Number(m[1]), MAX_TTL);
    if (/\bno-cache\b/.test(cc)) return 0;
    return DEFAULT_TTL;
}

/**
 * Store a rewritten response. `response` must not have been consumed; the
 * stored copy is a clone. `waitUntil` keeps the Worker alive for the put.
 */
export function storeRewritten(key, upstream, response, waitUntil) {
    const cache = edgeCache();
    if (!cache || upstream.status !== 200 || response.status !== 200) return;
    if (upstream.headers.has("set-cookie") || response.headers.has("set-cookie")) return;
    const ttl = sharedTtl(upstream.headers);
    if (ttl <= 0) return;
    const length = Number(response.headers.get("content-length") || 0);
    if (!length || length > MAX_BYTES) return;
    const headers = new Headers(response.headers);
    // The browser must not keep a Worker copy (see response.mjs); the edge may.
    headers.set("x-fusionproxy-browser-cache", headers.get("cache-control") || "");
    headers.set("cache-control", "public, max-age=" + ttl);
    headers.delete("x-siteproxy-request-id");
    const put = cache.put(key, new Response(response.clone().body, { status: 200, headers })).catch(() => {});
    if (waitUntil) {
        try {
            waitUntil(put);
        } catch {
            // No execution context (tests): the put still runs best-effort.
        }
    }
}
