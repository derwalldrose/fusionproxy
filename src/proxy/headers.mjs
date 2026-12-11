/**
 * Response-header policy shared by proxied responses and SiteProxy's own
 * pages. Target-issued policy and transport headers must not act on the proxy
 * origin.
 */

import { getConfig } from "../config.mjs";

export const UNSAFE_RESPONSE_HEADERS = [
    "content-security-policy",
    "content-security-policy-report-only",
    "cross-origin-embedder-policy",
    "cross-origin-opener-policy",
    "x-frame-options",
    "strict-transport-security",
    "clear-site-data",
    "link",
    "report-to",
    "reporting-endpoints",
    "nel",
    "alt-svc",
    "expect-ct",
    "public-key-pins",
    "public-key-pins-report-only"
];

export function sanitizeResponseHeaders(headers) {
    if (!headers) {
        return;
    }
    for (const name of UNSAFE_RESPONSE_HEADERS) {
        headers.delete(name);
    }
}

export function isSiteProxyOwnPath(pathname, config = getConfig()) {
    const tokenPrefix = config.token_prefix.endsWith("/") ? config.token_prefix : config.token_prefix + "/";
    return (
        pathname === "/__siteproxy_unregister" ||
        pathname === tokenPrefix ||
        pathname === tokenPrefix.slice(0, -1) ||
        pathname === tokenPrefix + "siteproxy_service_worker.js" ||
        pathname.endsWith("siteproxy-response-injected.js")
    );
}

export function applyOwnPageHeaders(headers) {
    headers.set("Content-Security-Policy", "frame-ancestors 'self'");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "same-origin");
    headers.set("Cache-Control", "no-store");
}
