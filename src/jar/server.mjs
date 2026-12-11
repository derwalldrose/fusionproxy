/**
 * Worker-side glue between HTTP requests/responses and the cookie jar.
 */
import {
    clearHost,
    jarCookieHeader,
    jarSetCookieLines,
    loadJar,
    siteOf,
    storeSetCookies
} from "./core.mjs";

/** Split a combined Set-Cookie header the way the runtime exposes it. */
export function getSetCookies(headers) {
    try {
        if (typeof headers.getSetCookie === "function") return headers.getSetCookie();
    } catch {
        // fall through
    }
    const raw = headers.get("set-cookie");
    return raw ? raw.split(/,(?=\s*[^;,=\s]+=)/) : [];
}

function isCrossSite(pageUrl, target) {
    if (!pageUrl) return false;
    try {
        return siteOf(new URL(pageUrl).hostname) !== siteOf(target.hostname);
    } catch {
        return false;
    }
}

/**
 * Cookie header to send upstream for `target`, built from the browser's jar
 * cookies only; the browser's other cookies (the proxy's own, other sites')
 * are never forwarded.
 */
export function upstreamCookieHeader(browserCookie, target, { pageUrl = "", mode = "", dest = "" } = {}) {
    const jar = loadJar(browserCookie, { forHost: target.hostname.toLowerCase() });
    return jarCookieHeader(jar, target, {
        crossSite: isCrossSite(pageUrl, target),
        topLevelNav: mode === "navigate" && (dest === "document" || dest === "")
    });
}

/**
 * Proxy Set-Cookie lines for one upstream response: each upstream cookie
 * stored in (or expired from) the jar, plus Clear-Site-Data handling.
 */
export function proxySetCookieLines(browserCookie, target, upstreamHeaders, { proxySecure }) {
    const jar = loadJar(browserCookie, {});
    const clearSiteData = upstreamHeaders.get("clear-site-data") || "";
    if (/"(cookies|\*)"/i.test(clearSiteData)) {
        clearHost(jar, target.hostname, { proxySecure });
    }
    storeSetCookies(jar, target, getSetCookies(upstreamHeaders), { proxySecure });
    return jarSetCookieLines(jar, { proxySecure });
}
