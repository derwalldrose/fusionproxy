/**
 * ES module specifiers.
 *
 * `import "https://cdn.example/x.js"` and `import("https://...")` are resolved
 * by the browser's module loader, which neither the page script's patches nor
 * the Service Worker's URL repair can change: an absolute specifier, in an
 * inline module or inside any module file, went straight to the real host.
 *
 * An import map fixes this at the loader. Specifier-map keys that end in "/"
 * are prefix matches and the longest key wins, so
 *
 *     "https://": "<proxy>/<token>/https/",
 *     "http://":  "<proxy>/<token>/http/",
 *     "<proxy origin>/": "<proxy origin>/"
 *
 * sends every absolute module URL through the proxy while URLs already on the
 * proxy (relative specifiers resolve to those) map to themselves. "https://"
 * is not a valid URL on its own, so the browser keeps it as a literal prefix.
 *
 * A page may carry its own import map; its addresses are proxied and the
 * proxy's prefixes merged into the first one, since older browsers accept only
 * one import map per document.
 */

function proxyEntries(proxyUrlPrefix) {
    const origin = new URL(proxyUrlPrefix).origin;
    return {
        "https://": proxyUrlPrefix + "https/",
        "http://": proxyUrlPrefix + "http/",
        [origin + "/"]: origin + "/"
    };
}

/**
 * Root-relative specifiers (`import "/_astro/react.js"`, what Vite and Astro
 * emit) resolve against the proxy origin, to a bare path outside the token.
 * The proxy can still serve it (it recovers the site from the Referer), but
 * the module then has a different URL from the same file reached through a
 * relative or absolute specifier, so the browser runs two copies of it: two
 * Reacts, and every hook call fails (www.cloudflare.com). Inside the page's
 * own site, the scope below maps the bare origin to that site's proxy prefix.
 * Modules from other hosts keep the bare path; the proxy's Referer fallback
 * resolves them against their own host.
 */
function pageScopes(proxyUrlPrefix, pageUrl) {
    let page;
    try {
        page = new URL(pageUrl);
    } catch {
        return {};
    }
    if (page.protocol !== "http:" && page.protocol !== "https:") return {};
    const origin = new URL(proxyUrlPrefix).origin;
    const sitePrefix = proxyUrlPrefix + page.protocol.slice(0, -1) + "/" + page.host + "/";
    return { [sitePrefix]: { [origin + "/"]: sitePrefix, [proxyUrlPrefix]: proxyUrlPrefix } };
}

export function proxyImportMapTag(proxyUrlPrefix, pageUrl) {
    const map = { imports: proxyEntries(proxyUrlPrefix) };
    const scopes = pageScopes(proxyUrlPrefix, pageUrl);
    if (Object.keys(scopes).length) map.scopes = scopes;
    return '<script type="importmap">' + JSON.stringify(map) + "</script>";
}

function proxify(value, baseUrl, proxyUrlPrefix) {
    if (typeof value !== "string") return value;
    let resolved;
    try {
        resolved = new URL(value, baseUrl);
    } catch {
        return value;
    }
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") return value;
    if (resolved.href.startsWith(new URL(proxyUrlPrefix).origin + "/")) return value;
    // Keep a trailing slash: prefix entries must still end in "/".
    return proxyUrlPrefix + resolved.protocol.slice(0, -1) + "/" + resolved.host + resolved.pathname + resolved.search;
}

function proxifyMap(map, baseUrl, proxyUrlPrefix) {
    if (!map || typeof map !== "object") return {};
    const out = {};
    for (const [key, value] of Object.entries(map)) out[key] = proxify(value, baseUrl, proxyUrlPrefix);
    return out;
}

/** Rewrite the addresses in one import map's JSON text and add the proxy prefixes. */
export function rewriteImportMapJson(text, baseUrl, proxyUrlPrefix) {
    let map;
    try {
        map = JSON.parse(text);
    } catch {
        return null;
    }
    if (!map || typeof map !== "object") return null;
    const imports = { ...proxyEntries(proxyUrlPrefix), ...proxifyMap(map.imports, baseUrl, proxyUrlPrefix) };
    const result = { ...map, imports };
    result.scopes = pageScopes(proxyUrlPrefix, baseUrl);
    if (map.scopes && typeof map.scopes === "object") {
        for (const [scope, entries] of Object.entries(map.scopes)) {
            const key = proxify(scope, baseUrl, proxyUrlPrefix);
            result.scopes[key] = { ...(result.scopes[key] || {}), ...proxifyMap(entries, baseUrl, proxyUrlPrefix) };
        }
    }
    if (!Object.keys(result.scopes).length) delete result.scopes;
    if (map.integrity) delete result.integrity; // the proxy may change the bytes
    return JSON.stringify(result);
}

const IMPORT_MAP_RE = /(<script\b[^>]*\btype\s*=\s*["']?importmap["']?[^>]*>)([\s\S]*?)(<\/script>)/gi;

/**
 * Rewrite every import map in an HTML document. Returns the new HTML and
 * whether the document had an import map of its own.
 */
export function rewriteImportMaps(html, baseUrl, proxyUrlPrefix) {
    let found = false;
    const out = html.replace(IMPORT_MAP_RE, (match, open, body, close) => {
        found = true;
        const next = rewriteImportMapJson(body, baseUrl, proxyUrlPrefix);
        return next === null ? match : open + next + close;
    });
    return { html: out, found };
}
