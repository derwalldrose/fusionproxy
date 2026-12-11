/**
 * Direct sites.
 *
 * Some sites work better without the proxy: Google refuses Cloudflare's egress
 * addresses, and sites behind Cloudflare Turnstile (linux.do, nodeseek.com)
 * cannot be verified through a Worker. The user's browser may reach them on
 * its own (DoH, or because Cloudflare addresses are not blocked).
 *
 * The list comes from the `__px_direct` cookie, which the homepage's settings
 * write, or else from the DIRECT_SITES variable, or else DEFAULT_DIRECT_SITES.
 * An entry matches the host itself and its subdomains. A top-level navigation
 * to a proxied URL on such a host is answered with a redirect to the real URL;
 * subresources are still proxied.
 */
import { getConfig } from "../config.mjs";

export const DEFAULT_DIRECT_SITES = ["google.com", "linux.do", "nodeseek.com"];
export const DIRECT_COOKIE = "__px_direct";
const MAX_ENTRIES = 100;

/** Parse a comma/space/newline separated list of host names. */
export function parseDirectSites(raw) {
    if (raw === undefined || raw === null) return null;
    const out = [];
    for (let item of String(raw).split(/[\s,，;]+/)) {
        item = item.trim().toLowerCase();
        if (!item) continue;
        // Accept pasted URLs and "*.example.com".
        item = item.replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "").replace(/^\*\./, "").replace(/^\.+|\.+$/g, "");
        if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(item) && !out.includes(item)) out.push(item);
        if (out.length >= MAX_ENTRIES) break;
    }
    return out;
}

function readCookie(header, name) {
    for (const part of String(header || "").split(";")) {
        const index = part.indexOf("=");
        if (index > 0 && part.slice(0, index).trim() === name) {
            try {
                return decodeURIComponent(part.slice(index + 1).trim());
            } catch {
                return null;
            }
        }
    }
    return null;
}

/** The direct-site list for one request. */
export function directSitesFor(cookieHeader, config = getConfig()) {
    const fromCookie = readCookie(cookieHeader, DIRECT_COOKIE);
    if (fromCookie !== null) return parseDirectSites(fromCookie);
    const fromEnv = config.direct_sites ? parseDirectSites(config.direct_sites) : null;
    return fromEnv && fromEnv.length ? fromEnv : DEFAULT_DIRECT_SITES;
}

export function isDirectHost(host, sites) {
    const h = String(host || "").toLowerCase().replace(/:\d+$/, "");
    return sites.some((site) => h === site || h.endsWith("." + site));
}

/** Real URL of a proxy path ("/tok/https/host/path?q"), or null. */
export function realUrlOfProxyPath(pathAndQuery, tokenPrefix) {
    const root = tokenPrefix.endsWith("/") ? tokenPrefix : tokenPrefix + "/";
    if (!pathAndQuery.startsWith(root)) return null;
    const match = pathAndQuery.slice(root.length).match(/^(https?)\/([^/?#]+)(.*)$/);
    if (!match) return null;
    try {
        return new URL(match[1] + "://" + match[2] + (match[3].startsWith("/") ? match[3] : "/" + match[3]));
    } catch {
        return null;
    }
}

export const redirectDirectNavigation = async (context, next) => {
    const raw = context.req.raw;
    const isTopNavigation =
        (raw.method === "GET" || raw.method === "HEAD") &&
        (raw.headers.get("sec-fetch-dest") || "").toLowerCase() === "document" &&
        (raw.headers.get("sec-fetch-mode") || "").toLowerCase() === "navigate";
    if (isTopNavigation) {
        const config = getConfig();
        const url = new URL(context.req.extractedUrl || raw.url);
        const real = realUrlOfProxyPath(url.pathname + url.search, config.token_prefix);
        if (real && isDirectHost(real.host, directSitesFor(raw.headers.get("cookie"), config))) {
            return new Response(null, { status: 302, headers: { Location: real.href, "Cache-Control": "no-store" } });
        }
    }
    return next();
};
