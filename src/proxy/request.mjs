/**
 * Proxy request middleware.
 *
 * Resolves the target URL, builds upstream headers, forwards the request, and
 * hands the upstream Response to the response builder. Token/referer/cookie
 * normalization runs before this module.
 */
import { getConfig } from "../config.mjs";
import { buildProxyResponse } from "./response.mjs";
import { parseProtocolHost, parseCookieHeader, stripProxyHeaders, unproxyUrlString } from "./cookies.mjs";
import { proxySetCookieLines, upstreamCookieHeader } from "../jar/server.mjs";
import { siteOf } from "../jar/core.mjs";
import { isCacheableRequest, lookupRewritten, rewriteCacheKey, storeRewritten } from "./rewrite-cache.mjs";
import { validateTargetUrl, BlockedTargetError } from "../security/target.mjs";
import { UNSAFE_RESPONSE_HEADERS } from "./headers.mjs";
import { targetFromProxyReferer } from "./referer.mjs";

const CLOUDFLARE_RUM_PATH = "/cdn-cgi/rum";

function appendFallbackPath(prefix, pathname) {
    return pathname === "/" ? prefix + "/" : prefix + pathname;
}
function isCloudflareRumRequest(targetUrl) {
    try {
        return new URL(targetUrl).pathname === CLOUDFLARE_RUM_PATH;
    } catch {
        return false;
    }
}

var proxyRequestMiddleware = async (context, next, options = {}) => {
    let configProvider = options.getConfig || getConfig;
    let protocolHostParser = options.pathname2protocol_host || parseProtocolHost;
    let responseBuilder = options.responseModification || buildProxyResponse;
    let fetchImpl = options.fetch || fetch;
    let config = configProvider();
    let { req: req } = context;
    let tokenPrefix = config.token_prefix;
    let proxyPrefix = config.proxy_url + tokenPrefix;
    let proxyHost = config.proxy_url.substring(config.proxy_url.indexOf("//") + 2);
    if (proxyHost.indexOf(":") !== -1) {
        proxyHost = proxyHost.substring(0, proxyHost.indexOf(":"));
    }
    // Resolve the upstream target. The token path is authoritative; Referer and
    // proxy cookies are only compatibility fallbacks for older pages.
    let requestUrl = new URL(req.extractedUrl);
    if (!requestUrl.pathname.startsWith(tokenPrefix)) {
        let referer = context.req.header("referer");
        if (referer && referer.startsWith(proxyPrefix)) {
            const refererTarget = targetFromProxyReferer(referer, proxyPrefix);
            if (refererTarget) {
                requestUrl.pathname = appendFallbackPath(
                    tokenPrefix + refererTarget.protocol + "/" + refererTarget.host,
                    requestUrl.pathname
                );
                req.extractedUrl = requestUrl.toString();
            }
        }
    }
    if (!requestUrl.pathname.startsWith(tokenPrefix)) {
        let cookieValues = parseCookieHeader(req.raw.headers.cookie || "");
        let cookieProtocol = cookieValues.proxy_real_protocol;
        let cookieHost = cookieValues.proxy_real_host;
        if (cookieProtocol && cookieHost && (cookieProtocol === "http" || cookieProtocol === "https")) {
            requestUrl.pathname = appendFallbackPath(
                tokenPrefix + cookieProtocol + "/" + cookieHost,
                requestUrl.pathname
            );
            req.extractedUrl = requestUrl.toString();
        }
    }
    if (!requestUrl.pathname.startsWith(tokenPrefix)) {
        return next();
    }
    let pathAfterPrefix = requestUrl.pathname.substring(tokenPrefix.length);
    let { protocol: targetProtocol, host: targetHost } = protocolHostParser(pathAfterPrefix);
    let fallbackCookieValues = parseCookieHeader(req.raw.headers.cookie || "");
    if (!targetProtocol || !targetHost) {
        targetProtocol = fallbackCookieValues.proxy_real_protocol;
        targetHost = fallbackCookieValues.proxy_real_host;
    }
    if (targetProtocol !== "http" && targetProtocol !== "https") {
        return next();
    }
    let targetOrigin = targetProtocol + "://" + targetHost;
    req.proxy_real_host = targetHost;
    req.proxy_real_protocol = targetProtocol;
    let rewritePath = (pathParam) => {
        const targetBase = tokenPrefix + targetProtocol + "/";
        const withoutToken = pathParam.startsWith(targetBase) ? pathParam.slice(targetBase.length) : pathParam;
        const hostEnd = withoutToken.indexOf("/");
        let unproxiedPath = hostEnd === -1 ? "" : withoutToken.slice(hostEnd);
        unproxiedPath = unproxyUrlString(unproxiedPath, config);
        if (unproxiedPath === "") {
            return "/";
        } else {
            return unproxiedPath;
        }
    };
    let targetUrl = targetOrigin + rewritePath(requestUrl.pathname) + requestUrl.search;
    try {
        await validateTargetUrl(targetUrl, { proxyUrl: config.proxy_url });
    } catch (error) {
        if (error instanceof BlockedTargetError) {
            context.res = new Response(error.message, {
                status: error.status || 403,
                headers: { "Content-Type": "text/plain; charset=utf-8" }
            });
            return;
        }
        throw error;
    }
    // Cloudflare Web Analytics posts telemetry to /cdn-cgi/rum on the target
    // origin. Proxying it only produces target-site 404s and leaks page activity,
    // so acknowledge it locally as a successful no-content report.
    if (isCloudflareRumRequest(targetUrl)) {
        context.res = new Response(null, {
            status: 204
        });
        return;
    }
    // Forward CORS preflight directly; no body rewriting is needed.
    if (context.req.method === "OPTIONS") {
        let optionsUrl = targetOrigin + rewritePath(requestUrl.pathname) + requestUrl.search;
        let optionsHeaders = new Headers(context.req.raw.headers);
        stripProxyHeaders(optionsHeaders);
        optionsHeaders.set("host", targetHost);
        let optionsResponse = await fetchImpl(optionsUrl, {
            method: "OPTIONS",
            headers: optionsHeaders,
            redirect: "manual"
        });
        context.res = optionsResponse;
        return;
    }
    req.proxy_real_host = targetHost;
    // Build the upstream request headers. Internal cookies and proxy-identifying
    // headers are removed; cookies over the limit are expired client-side.
    let buildForwardHeaders = async (requestHeaders, protocolParam, hostParam) => {
        let activeConfig = configProvider();
        let proxyBase = activeConfig.proxy_url + activeConfig.token_prefix;
        let headerObject = {};
        requestHeaders.forEach((headerValue, headerName) => {
            headerObject[headerName] = headerValue;
        });
        // The browser's cookies are never forwarded as they are: the target
        // gets only its own cookies from the jar (added below, once the real
        // Referer is known).
        let rawCookieHeader = "";
        for (let cookieHeaderKey of Object.keys(headerObject)) {
            if (cookieHeaderKey.toLowerCase() === "cookie") {
                rawCookieHeader = headerObject[cookieHeaderKey];
                delete headerObject[cookieHeaderKey];
            }
        }
        if (headerObject["siteproxy-newreferer"]) {
            headerObject.referer = headerObject["siteproxy-newreferer"];
            let refererUrl = new URL(headerObject["siteproxy-newreferer"]);
            if (headerObject.origin) {
                headerObject.origin = refererUrl.origin;
            }
        } else if (headerObject.referer && headerObject.referer.startsWith(proxyBase)) {
            headerObject.referer = headerObject.referer.substring(proxyBase.length);
            if (headerObject.referer.startsWith("/")) {
                headerObject.referer = headerObject.referer.substring(1);
            }
            if (headerObject.referer.startsWith("https/")) {
                headerObject.referer = "https://" + headerObject.referer.substring(6);
            } else if (headerObject.referer.startsWith("http/")) {
                headerObject.referer = "http://" + headerObject.referer.substring(5);
            }
            if (headerObject.origin) {
                try {
                    headerObject.origin = new URL(headerObject.referer).origin;
                } catch {
                    headerObject.origin = protocolParam + "://" + hostParam;
                }
            }
        } else {
            // A Referer on the proxy origin outside the token prefix (a page whose
            // referrer policy trimmed it to the origin) must not reach the target.
            // The page script reports the real page URL in siteproxy-real-referer.
            const proxyOrigin = new URL(activeConfig.proxy_url).origin;
            let pageReal = "";
            try {
                const hint = new URL(headerObject["siteproxy-real-referer"] || "");
                if (hint.protocol === "https:" || hint.protocol === "http:") pageReal = hint.href;
            } catch {
                // No usable hint.
            }
            if (headerObject.referer) {
                let refererOrigin = "";
                try {
                    refererOrigin = new URL(headerObject.referer).origin;
                } catch {
                    // Malformed: replaced below.
                }
                if (!refererOrigin || refererOrigin === proxyOrigin) {
                    if (pageReal) {
                        // Keep the trimming the browser applied: origin only.
                        headerObject.referer =
                            headerObject.referer.replace(/^[^?#]*?:\/\/[^/]+\/?$/, "") === "" ? new URL(pageReal).origin + "/" : pageReal;
                    } else {
                        headerObject.referer = protocolParam + "://" + hostParam + "/";
                    }
                }
            }
            if (headerObject.origin === activeConfig.proxy_url || headerObject.origin === proxyOrigin) {
                headerObject.origin = pageReal ? new URL(pageReal).origin : protocolParam + "://" + hostParam;
            }
        }
        const secFetchSite = headerObject["sec-fetch-site"];
        if (secFetchSite && secFetchSite !== "none") {
            try {
                const pageUrl = headerObject.referer
                    ? new URL(headerObject.referer)
                    : headerObject.origin
                      ? new URL(headerObject.origin)
                      : null;
                const targetUrl = new URL(protocolParam + "://" + hostParam);
                if (pageUrl) {
                    headerObject["sec-fetch-site"] =
                        pageUrl.origin === targetUrl.origin
                            ? "same-origin"
                            : siteOf(pageUrl.hostname) === siteOf(targetUrl.hostname)
                              ? "same-site"
                              : "cross-site";
                }
            } catch {
                // Leave the browser's value if either origin cannot be parsed.
            }
        }
        const jarCookie = upstreamCookieHeader(rawCookieHeader, new URL(targetUrl), {
            pageUrl: headerObject.referer || "",
            mode: headerObject["sec-fetch-mode"] || "",
            dest: headerObject["sec-fetch-dest"] || ""
        });
        if (jarCookie) {
            headerObject.cookie = jarCookie;
        }
        return headerObject;
    };
    // Filter upstream response headers and scope Set-Cookie to the proxy path.
    let processResponseHeaders = async (responseHeaders, overflowHeaderTarget) => {
        let resultHeaders = new Headers();
        let maxHeaderLength = 16 * 1024;
        let unsafeResponseHeaders = new Set(UNSAFE_RESPONSE_HEADERS);
        let reportOnlyHeaders = new Set([
            "report-to",
            "nel",
            "reporting-endpoints",
            "cross-origin-embedder-policy-report-only",
            "cross-origin-opener-policy-report-only",
            "permissions-policy-report-only",
            "content-security-policy-report-only"
        ]);
        let hasTransferEncoding = responseHeaders.has("transfer-encoding");
        responseHeaders.forEach((responseHeaderValue, responseHeaderName) => {
            let lowerName = responseHeaderName.toLowerCase();
            if (lowerName !== "set-cookie") {
                if (
                    unsafeResponseHeaders.has(lowerName) ||
                    reportOnlyHeaders.has(lowerName) ||
                    (lowerName === "content-length" && hasTransferEncoding)
                ) {
                    return;
                }
                if (responseHeaderValue && responseHeaderValue.length > maxHeaderLength) {
                    if ((responseHeaders.get("content-type") || "").toLowerCase().includes("text/event-stream")) {
                        console.log(
                            "Dropping oversized response header (streaming response):",
                            responseHeaderName,
                            "size=",
                            responseHeaderValue.length
                        );
                        return;
                    }
                    if (!overflowHeaderTarget) {
                        console.log(
                            "Dropping oversized response header (no service worker to unwrap it):",
                            responseHeaderName,
                            "size=",
                            responseHeaderValue.length
                        );
                        return;
                    }
                    overflowHeaderTarget[responseHeaderName] = responseHeaderValue;
                    console.log(
                        "Smuggling oversized response header via body:",
                        responseHeaderName,
                        "size=",
                        responseHeaderValue.length
                    );
                    return;
                }
                resultHeaders.set(responseHeaderName, responseHeaderValue);
            }
        });
        for (const line of proxySetCookieLines(context.req.raw.headers.get("cookie") || "", new URL(targetUrl), responseHeaders, {
            proxySecure: config.proxy_url.startsWith("https:")
        })) {
            resultHeaders.append("Set-Cookie", line);
        }
        return resultHeaders;
    };
    // The final upstream URL. Only http/https is allowed by the checks above.
    req.proxy_target_url = targetUrl;
    let forwardHeaders;
    try {
        forwardHeaders = await buildForwardHeaders(context.req.raw.headers, targetProtocol, targetHost);
    } catch (headerError) {
        console.error("Error in proxyHeaderProcess:", headerError);
        context.res = new Response("Internal Server Error: Header processing failed", {
            status: 500
        });
        return;
    }
    let headerEntries = forwardHeaders;
    forwardHeaders = new Headers();
    for (let forwardHeaderName in headerEntries) {
        if (headerEntries.hasOwnProperty(forwardHeaderName)) {
            forwardHeaders.append(forwardHeaderName, headerEntries[forwardHeaderName]);
        }
    }
    let body = context.req.method !== "GET" ? await context.req.arrayBuffer() : undefined;
    if (body && body.byteLength === 0) {
        body = undefined;
    }
    stripProxyHeaders(forwardHeaders);
    forwardHeaders.set("host", targetHost);
    forwardHeaders.set("Accept-Encoding", "gzip");
    // Anonymous script/stylesheet requests may be answered from the rewrite cache.
    const cacheKey = isCacheableRequest(context.req.method, forwardHeaders, targetUrl)
        ? rewriteCacheKey(targetUrl, proxyPrefix, (forwardHeaders.get("sec-fetch-dest") || "").toLowerCase())
        : null;
    if (cacheKey) {
        const cached = await lookupRewritten(cacheKey);
        if (cached) {
            context.res = cached;
            return;
        }
    }
    let proxyResponse;
    try {
        proxyResponse = await fetchImpl(targetUrl, {
            method: context.req.method,
            headers: forwardHeaders,
            body: body,
            redirect: "manual",
            decompress: false
        });
        if (proxyResponse.status >= 400) {
            console.warn(
                "Upstream returned " +
                    proxyResponse.status +
                    " for " +
                    targetUrl +
                    " (request " +
                    (req.requestId || "unknown") +
                    ")"
            );
        }
    } catch (fetchError) {
        console.error(
            "Fetch error occurred (request " + (req.requestId || "unknown") + "):",
            fetchError.message,
            "Proxy URL:",
            targetUrl,
            "Method:",
            context.req.method
        );
        context.res = new Response("Proxy fetch error", {
            status: 502
        });
        return;
    }
    // The service worker opts into the body-header envelope only when present.
    let oversizedHeaders = context.req.raw.headers.get("siteproxy-sw") === "1" ? {} : null;
    let newResHeaders = await processResponseHeaders(proxyResponse.headers, oversizedHeaders);
    context.res = await responseBuilder({
        proxyResponse: proxyResponse,
        newResHeaders: newResHeaders,
        req: req,
        oversizedHeaders
    });
    if (cacheKey && req.rewrittenAsset) {
        let waitUntil = null;
        try {
            const executionCtx = context.executionCtx;
            waitUntil = executionCtx.waitUntil.bind(executionCtx);
        } catch {
            // Hono throws when there is no execution context (unit tests).
        }
        storeRewritten(cacheKey, proxyResponse, context.res, waitUntil);
    }
};

export { proxyRequestMiddleware };
