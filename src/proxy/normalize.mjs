/**
 * Path normalization before proxying.
 *
 * Converts token, Referer, or proxy-cookie paths into the canonical
 * /{token}/{protocol}/{host}/... form. It does not fetch anything itself.
 */
import { getConfig } from "../config.mjs";
import { parseProtocolHost } from "./cookies.mjs";
import { targetFromProxyReferer } from "./referer.mjs";

var parseCookieStringSimple = (cookieString) => {
    let cookies = {};
    cookieString.split(";").forEach((part) => {
        let [name, value] = part.split("=").map((item) => item.trim());
        cookies[name] = value;
    });
    return cookies;
};
function appendFallbackPath(prefix, pathname) {
    return !pathname || pathname === "/" ? prefix + "/" : prefix + pathname;
}
// Normalize token/referer/cookie-derived paths into a proxied target URL.
var normalizeProxyRequest = async (context, next) => {
    let config = getConfig();
    let proxyPrefix = config.proxy_url + config.token_prefix;
    let requestUrl = new URL(context.req.url);
    context.req.extractedUrl = context.req.url;
    let pathname = requestUrl.pathname;
    let hadTokenPrefix = false;
    if (requestUrl.pathname.startsWith(config.token_prefix)) {
        pathname = requestUrl.pathname.substring(config.token_prefix.length);
        hadTokenPrefix = true;
    }
    let tokenIndex = pathname.indexOf(config.token_prefix);
    if (tokenIndex !== -1) {
        pathname = pathname.substring(tokenIndex + config.token_prefix.length);
        let { protocol: protocol, host: host } = parseProtocolHost(pathname);
        if (protocol === "http" || protocol === "https") {
            pathname = pathname.substring(pathname.indexOf(host) + host.length);
            if (pathname === "" && !requestUrl.pathname.endsWith("/")) {
                const canonicalUrl =
                    requestUrl.origin + requestUrl.pathname + "/" + requestUrl.search;
                return context.redirect(canonicalUrl);
            }
            let rewrittenUrl = "" + proxyPrefix + protocol + "/" + host + pathname + requestUrl.search;
            context.req.extractedUrl = rewrittenUrl;
            return await next();
        }
    }
    let { protocol: cookieProtocol, host: cookieHost } = parseProtocolHost(pathname);
    if (cookieProtocol === "http" || cookieProtocol === "https") {
        const targetPath = pathname.substring(
            pathname.indexOf(cookieHost) + cookieHost.length
        );
        if (targetPath === "" && !requestUrl.pathname.endsWith("/")) {
            const canonicalUrl =
                requestUrl.origin + requestUrl.pathname + "/" + requestUrl.search;
            return context.redirect(canonicalUrl);
        }
        const targetPrefix =
            proxyPrefix + cookieProtocol + "/" + cookieHost;
        context.req.extractedUrl =
            appendFallbackPath(targetPrefix, targetPath) + requestUrl.search;
        return await next();
    } else if (pathname === "") {
        let homeUrl = proxyPrefix;
        if (pathname) {
            context.req.extractedUrl = homeUrl;
        }
        if (hadTokenPrefix) {
            return context.redirect(homeUrl);
        } else {
            return await next();
        }
    } else if (cookieProtocol !== "http" && cookieProtocol !== "https") {
        const refererTarget = targetFromProxyReferer(
            context.req.raw.headers.get("referer"),
            proxyPrefix
        );
        if (refererTarget) {
            let targetPrefix =
                proxyPrefix + refererTarget.protocol + "/" + refererTarget.host;
            let refererRewrittenUrl =
                appendFallbackPath(targetPrefix, pathname) + requestUrl.search;
            context.req.extractedUrl = refererRewrittenUrl;
            return await next();
        }
        let cookieValues = parseCookieStringSimple(context.req.raw.headers.get("cookie") || "");
        cookieProtocol = cookieValues.proxy_real_protocol;
        cookieHost = cookieValues.proxy_real_host;
        if (cookieProtocol && cookieHost) {
            let targetPrefix = "" + proxyPrefix + cookieProtocol + "/" + cookieHost;
            let cookieRewrittenUrl = appendFallbackPath(targetPrefix, pathname) + requestUrl.search;
            if (pathname) {
                context.req.extractedUrl = cookieRewrittenUrl;
            }
            return await next();
        }
        if (config.default_password) {
            let defaultHomeUrl = proxyPrefix;
            if (pathname) {
                context.req.extractedUrl = defaultHomeUrl;
            }
            return context.redirect(defaultHomeUrl);
        }
    }
    let unproxiedSearch = unproxyUrl(requestUrl.search);
    if (unproxiedSearch !== requestUrl.search) {
        let searchRewrittenUrl = requestUrl.protocol + "//" + requestUrl.host + requestUrl.pathname + unproxiedSearch;
        if (pathname) {
            context.req.extractedUrl = searchRewrittenUrl;
        }
        return await next();
    }
    await next();
};
var unproxyUrl = (url) => {
    let config = getConfig();
    let proxyPrefix = config.proxy_url + config.token_prefix;
    let result = url;
    for (const protocol of ["https", "http"]) {
        const marker = proxyPrefix + protocol + "/";
        const markerIndex = result.indexOf(marker);
        if (markerIndex === -1) {
            continue;
        }
        const hostStart = markerIndex + marker.length;
        const hostEnd = result.indexOf("/", hostStart);
        const host = result.slice(hostStart, hostEnd === -1 ? result.length : hostEnd);
        const rest = hostEnd === -1 ? "" : result.slice(hostEnd);
        result = result.slice(0, markerIndex) + protocol + "://" + host + rest;
        break;
    }
    result = result || "";
    return result;
};

export { normalizeProxyRequest };
