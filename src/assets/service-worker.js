/*
 * Deobfuscated from siteproxy 2.7.11 (bundle.mjs).
 * Generated with Node 22.14.0 + webcrack 2.15.1 plus a local string-array prepass.
 * This is a reverse-engineered equivalent, not the original source.
 * See README.md in this directory for scope and limitations.
 */
var hostMap = {};
function stripProxyPrefix(url) {
    if (!url.startsWith(proxy_url_prefix)) {
        return null;
    }
    const path = url.substring(proxy_url_prefix.length);
    const parts = path.split("/");
    if (parts.length >= 2) {
        const protocol = parts[0];
        const host = parts[1];
        return {
            protocol: protocol,
            host: host
        };
    }
    return null;
}
function cleanHostMap() {
    const now = Date.now();
    for (let key in hostMap) {
        if (now > hostMap[key].lasttime + 30000) {
            delete hostMap[key];
        }
    }
}
setInterval(cleanHostMap, 2000);
let decodeProxiedUrl = (input) => {
    input = input.replace(new RegExp(proxy_url_prefix + "(http[s]?)/([^/]+)", "g"), "$1://$2");
    input = input.replace(/___location/g, "location");
    input = input.replace(/___URL/g, "URL");
    input = input.replace(/___domain/g, "domain");
    input = input.replace(/___pushState/g, "pushState");
    input = input.replace(/___replaceState/g, "replaceState");
    input = input.replace(/navigator.___serviceWorker/g, "navigator.serviceWorker");
    input = input.replace(/document.___requestStorageAccessFor/g, "document.requestStorageAccessFor");
    return input;
};
self.addEventListener("message", (event) => {
    if (!event.data) {
        return;
    }
    if (event.data.type === "SKIP_WAITING") {
        self.skipWaiting();
    } else if (event.data.type === "PROXY_URL_HOST_MAP") {
        hostMap[event.data.data.pathname] = {
            real_protocol: event.data.data.real_protocol,
            real_host: event.data.data.real_host,
            lasttime: Date.now()
        };
    }
});
self.addEventListener("install", (event) => {
    // No static routes (event.addRoutes): with a "network" route for the proxy
    // paths, Chromium left some parser-inserted scripts pending forever after a
    // reload of a page this worker controlled. The fetch handler below returns
    // early for those paths instead.
    self.skipWaiting();
});
self.addEventListener("activate", (event) => {
    event.waitUntil(self.clients.claim());
});
const SITEPROXY_HEADER = new Uint8Array([0, 0, 83, 73, 84, 69, 80, 82, 79, 88, 89, 72, 68, 82, 0]);
function hasSiteProxyHeader(payload) {
    if (payload.byteLength < SITEPROXY_HEADER.length) {
        return false;
    }
    for (let index = 0; index < SITEPROXY_HEADER.length; index++) {
        if (payload[index] !== SITEPROXY_HEADER[index]) {
            return false;
        }
    }
    return true;
}
async function decodeOversizedHeaders(response) {
    if (response.headers.get("x-siteproxy-body-headers") !== "1") {
        return response;
    }
    let buffer;
    try {
        buffer = await response.arrayBuffer();
    } catch (error) {
        return response;
    }
    const bytes = new Uint8Array(buffer);
    if (!hasSiteProxyHeader(bytes)) {
        return new Response(buffer, {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers
        });
    }
    const offset = SITEPROXY_HEADER.length;
    if (bytes.byteLength < offset + 4) {
        return response;
    }
    const headerLength =
        (bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (headerLength < 0 || headerLength > bytes.byteLength - offset - 4) {
        return response;
    }
    const bodyStart = offset + 4;
    const bodyEnd = bodyStart + headerLength;
    let headerJson;
    try {
        headerJson = JSON.parse(new TextDecoder("utf-8").decode(bytes.subarray(bodyStart, bodyEnd)));
    } catch (parseError) {
        return response;
    }
    const body = bytes.subarray(bodyEnd);
    const headers = new Headers();
    response.headers.forEach((value, name) => {
        const lowerName = name.toLowerCase();
        if (lowerName === "x-siteproxy-body-headers") {
            return;
        }
        if (lowerName === "content-length") {
            return;
        }
        if (lowerName === "content-encoding") {
            return;
        }
        headers.append(name, value);
    });
    for (const headerPairs in headerJson) {
        headers.set(headerPairs, headerJson[headerPairs]);
    }
    headers.set("content-length", String(body.byteLength));
    return new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers: headers
    });
}
async function stripCspFromHtml(response) {
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    const headers = new Headers(response.headers);
    const hasCsp =
        headers.has("content-security-policy") || headers.has("content-security-policy-report-only");
    if (!hasCsp || contentType.indexOf("text/html") === -1) {
        return response;
    }
    const body = await response.arrayBuffer();
    headers.delete("content-security-policy");
    headers.delete("content-security-policy-report-only");
    headers.delete("content-encoding");
    headers.delete("transfer-encoding");
    headers.set("content-length", String(body.byteLength));
    return new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers: headers
    });
}

self.addEventListener("fetch", (event) => {
    // Navigation requests are already fully described by their proxy URL.
    // Do not call respondWith() for them; fetch(event.request) can itself be
    // rejected for a mode:"navigate" request in some browsers.
    if (event.request.mode === "navigate") {
        return;
    }
    // Requests that already carry a proxy path go to the network untouched.
    // Re-issuing them with fetch(event.request) would lose the request's
    // destination (Sec-Fetch-Dest: worker tells the proxy to prepend the Worker
    // runtime) and costs a Service Worker round trip per subresource.
    {
        const pathname = new URL(event.request.url).pathname;
        const tokenRoot = config_token_prefix.endsWith("/") ? config_token_prefix : config_token_prefix + "/";
        if (/^(https?|wss?)\//.test(pathname.slice(tokenRoot.length)) && pathname.startsWith(tokenRoot)) {
            return;
        }
    }
    event.respondWith(
        (async () => {
            try {
            const requestUrl = new URL(event.request.url);
            // Cloudflare reserves /cdn-cgi/speculation and may return 404 before
            // the request reaches the Worker. Answer in the controlling service
            // worker so prefetching is disabled without a network round trip.
            if (
                requestUrl.pathname === "/cdn-cgi/speculation" ||
                requestUrl.pathname.endsWith("/cdn-cgi/speculation")
            ) {
                return new Response('{"prefetch":[],"prerender":[]}', {
                    status: 200,
                    headers: {
                        "Content-Type": "application/speculationrules+json",
                        "Cache-Control": "no-store"
                    }
                });
            }
            const tokenPrefix = config_token_prefix.endsWith("/")
                ? config_token_prefix
                : config_token_prefix + "/";
            const alreadyProxied =
                requestUrl.pathname.startsWith(tokenPrefix + "http/") ||
                requestUrl.pathname.startsWith(tokenPrefix + "https/") ||
                requestUrl.pathname.startsWith(tokenPrefix + "ws/") ||
                requestUrl.pathname.startsWith(tokenPrefix + "wss/");
            if (alreadyProxied) {
                return await fetch(event.request);
            }
            let targetProtocol = proxy_real_protocol;
            let targetHost = proxy_real_host;
            let hostMatch = null;
            if (event.clientId) {
                hostMatch = await self.clients.get(event.clientId);
            }
            if (hostMatch && hostMatch.url && hostMatch.url.startsWith(proxy_url_prefix)) {
                const mappedUrl = stripProxyPrefix(hostMatch.url);
                if (mappedUrl) {
                    targetProtocol = mappedUrl.protocol;
                    targetHost = mappedUrl.host;
                }
            } else {
                const referer = event.request.headers.get("referer");
                if (referer) {
                    const unproxiedReferer = stripProxyPrefix(referer);
                    if (unproxiedReferer) {
                        targetProtocol = unproxiedReferer.protocol;
                        targetHost = unproxiedReferer.host;
                    }
                }
            }
            if (!targetProtocol || !targetHost) {
                return await fetch(event.request);
            }
            let targetOrigin = targetProtocol + "://" + targetHost;
            let targetUrl = event.request.url;
            let headers = new Headers(event.request.headers);
            headers.set("siteproxy-newreferer", targetOrigin);
            headers.set("siteproxy-sw", "1");
            let decodedSearch = decodeProxiedUrl(requestUrl.search);
            const serviceWorkerPrefix = config_token_prefix.endsWith("/")
                ? config_token_prefix
                : config_token_prefix + "/";
            const serviceWorkerPath = serviceWorkerPrefix + "siteproxy_service_worker.js";
            const isInternalRequest =
                config_proxy_url.endsWith(requestUrl.host) &&
                (requestUrl.pathname === "/siteproxy-response-injected.js" ||
                    requestUrl.pathname === serviceWorkerPath);
            if (targetProtocol != "undefined" && !isInternalRequest) {
                if (!requestUrl.pathname.startsWith(config_token_prefix)) {
                    if (targetHost !== requestUrl.host && !config_proxy_url.endsWith(requestUrl.host)) {
                        targetHost = requestUrl.host;
                    } else if (
                        headers.get("siteproxy-target-host") &&
                        config_proxy_url.endsWith(requestUrl.host) &&
                        !requestUrl.pathname.includes(config_token_prefix)
                    ) {
                        targetProtocol = headers.get("siteproxy-target-protocol");
                        targetHost = headers.get("siteproxy-target-host");
                        targetOrigin = headers.get("siteproxy-real-referer");
                        headers.set("siteproxy-newreferer", targetOrigin);
                    }
                    if (!config_proxy_url.endsWith(targetHost)) {
                        const targetPath = requestUrl.pathname.startsWith("/")
                            ? requestUrl.pathname
                            : "/" + requestUrl.pathname;
                        targetUrl =
                            proxy_url_prefix + targetProtocol + "/" + targetHost + targetPath + decodedSearch;
                    }
                }
            }
            const requestInit = {
                method: event.request.method,
                headers: headers,
                mode: "cors",
                credentials: "include",
                redirect: event.request.redirect
            };
            if (["POST", "PUT", "PATCH"].includes(event.request.method.toUpperCase())) {
                const clonedRequest = event.request.clone();
                const contentType = clonedRequest.headers.get("Content-Type");
                const contentEncoding = clonedRequest.headers.get("Content-Encoding");
                if (
                    !contentEncoding &&
                    contentType &&
                    (contentType.includes("json") || contentType.includes("text") || contentType.includes("form"))
                ) {
                    let bodyText = await clonedRequest.text();
                    bodyText = decodeProxiedUrl(bodyText);
                    requestInit.body = bodyText;
                } else {
                    let bodyBuffer = await clonedRequest.arrayBuffer();
                    requestInit.body = bodyBuffer;
                }
                const requestWithBody = new Request(targetUrl, requestInit);
                const response = await fetch(requestWithBody);
                return stripCspFromHtml(await decodeOversizedHeaders(response));
            } else {
                const requestNoBody = new Request(targetUrl, requestInit);
                const response = await fetch(requestNoBody);
                return stripCspFromHtml(await decodeOversizedHeaders(response));
            }
            } catch (error) {
                console.warn("[SiteProxy] service worker upstream request failed:", error);
                return new Response("Service Worker upstream request failed", {
                    status: 502,
                    headers: { "Content-Type": "text/plain; charset=utf-8" }
                });
            }
        })()
    );
});
