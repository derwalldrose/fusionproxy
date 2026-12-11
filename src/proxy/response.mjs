/**
 * Upstream response processing.
 *
 * Decompresses bodies, applies content rewriting, moves oversized
 * response headers into a service-worker envelope, and rewrites redirects.
 */

import { getConfig } from "../config.mjs";
import { runtimeAssets, workerRuntimeFor } from "../runtime-assets.mjs";
import { decompressBody } from "./encoding.mjs";
import { rewriteInlineScript } from "../rewrite/index.mjs";
import { canRewriteLegacyHtml, rewriteLegacyHtml } from "../rewrite/legacy-html.mjs";
import { proxyImportMapTag, rewriteImportMaps } from "../rewrite/importmap.mjs";
import {
    isDashManifest,
    isHlsManifest,
    MAX_MANIFEST_BYTES,
    rewriteDashManifest,
    rewriteHlsManifest
} from "../rewrite/manifest.mjs";

const MAX_REWRITE_BODY_BYTES = 16 * 1024 * 1024;
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);
const UTF8_DECODER = new TextDecoder("utf-8");
const UTF8_ENCODER = new TextEncoder();
const LATIN1_DECODER = new TextDecoder("iso-8859-1");
// Prepended to every rewritten script. Rewritten code reads `x.___location`
// for any `x.location`; where the page script has not defined a richer
// accessor (Workers, frames it has not reached), this one maps it straight
// back to `location`.
var locationGuardSnippet =
    "(function(){try{if(!Object.getOwnPropertyDescriptor(Object.prototype,'___location')){" +
    "Object.defineProperty(Object.prototype,'___location',{configurable:true,enumerable:false," +
    "get:function(){return this.location},set:function(v){this.location=v}})}}catch(e){}})();\n";
function rewriteWindowLocation(code) {
    return code.replace(/\bwindow\.location(\.href)?\s*=/g, (match, href) =>
        href ? "window.___location.href=" : "window.___location="
    );
}
var proxyRewriteUrl = ({
    location_value: locationValue,
    proxy_url_prefix: proxyUrlPrefix,
    token_prefix: tokenPrefix = ""
}) => {
    if (locationValue.startsWith(proxyUrlPrefix)) {
        return locationValue;
    }
    if (locationValue.startsWith("//")) {
        return proxyUrlPrefix + "https/" + locationValue.slice(2);
    }
    if (tokenPrefix && tokenPrefix.length < proxyUrlPrefix.length) {
        let basePrefix = proxyUrlPrefix.slice(0, -tokenPrefix.length);
        if (basePrefix && locationValue.startsWith(basePrefix)) {
            return locationValue;
        }
    }
    let replacementMap = {
        "^(http[s]?)://([-a-zA-Z0-9.]+(:[0-9]+)?)": proxyUrlPrefix + "$1/$2"
    };
    for (let pattern in replacementMap) {
        let regex = new RegExp(pattern, "g");
        locationValue = locationValue.replace(regex, replacementMap[pattern]);
    }
    return locationValue;
};
function rewriteLocation({
    location_value: locationValue,
    proxy_url_prefix: proxyUrlPrefix,
    proxy_real_protocol: proxyRealProtocol,
    proxy_real_host: proxyRealHost,
    token_prefix: tokenPrefix = ""
}) {
    if (tokenPrefix && locationValue.startsWith(tokenPrefix)) {
        return locationValue;
    }
    let rewrittenLocation = proxyRewriteUrl({
        location_value: locationValue,
        proxy_url_prefix: proxyUrlPrefix,
        proxy_real_protocol: proxyRealProtocol,
        proxy_real_host: proxyRealHost,
        token_prefix: tokenPrefix
    });
    if (locationValue.startsWith("/") && !locationValue.startsWith("//")) {
        rewrittenLocation = proxyUrlPrefix + proxyRealProtocol + "/" + proxyRealHost + rewrittenLocation;
    }
    return rewrittenLocation;
}
var SITEPROXY_HEADER = new Uint8Array([0, 0, 83, 73, 84, 69, 80, 82, 79, 88, 89, 72, 68, 82, 0]);
// Encode headers that exceed the platform limit into a body envelope. The
// service worker removes the envelope before the page sees the response.
function encodeOversizedHeadersBody(body, headers) {
    let headersJson = JSON.stringify(headers);
    let headersBytes = UTF8_ENCODER.encode(headersJson);
    let lengthBytes = new Uint8Array(4);
    lengthBytes[0] = (headersBytes.length >>> 24) & 255;
    lengthBytes[1] = (headersBytes.length >>> 16) & 255;
    lengthBytes[2] = (headersBytes.length >>> 8) & 255;
    lengthBytes[3] = headersBytes.length & 255;
    let totalLength = SITEPROXY_HEADER.length + lengthBytes.length + headersBytes.length + body.byteLength;
    let result = new Uint8Array(totalLength);
    let offset = 0;
    result.set(SITEPROXY_HEADER, offset);
    offset += SITEPROXY_HEADER.length;
    result.set(lengthBytes, offset);
    offset += lengthBytes.length;
    result.set(headersBytes, offset);
    offset += headersBytes.length;
    let bodyView =
        body instanceof Uint8Array
            ? new Uint8Array(body.buffer, body.byteOffset, body.byteLength)
            : new Uint8Array(body);
    result.set(bodyView, offset);
    return result;
}
// Build the final response after upstream fetch: rewrite redirects and the body,
// then optionally wrap oversized response headers.
function proxyUrlPrefixFor(config) {
    let base = config.proxy_url.endsWith("/") ? config.proxy_url.slice(0, -1) : config.proxy_url;
    return base + config.token_prefix;
}

function isUtf8Charset(charset) {
    const normalized = String(charset || "").toLowerCase().replace(/["']/g, "").trim();
    return !normalized || normalized === "utf-8" || normalized === "utf8" || normalized === "us-ascii";
}

function parseMediaTypes(contentType) {
    return String(contentType || "")
        .split(",")
        .map((value) => value.split(";")[0].trim().toLowerCase())
        .filter(Boolean);
}

function isJsonMediaType(mediaType) {
    return mediaType === "application/json" || mediaType === "text/json" || mediaType.endsWith("+json");
}

function concatChunks(chunks, totalLength) {
    const result = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return result;
}

function streamWithPrefix(chunks, reader) {
    return new ReadableStream({
        start(controller) {
            for (const chunk of chunks) {
                controller.enqueue(chunk);
            }
            const pump = () => {
                reader.read().then(
                    ({ done, value }) => {
                        if (done) {
                            controller.close();
                            return;
                        }
                        controller.enqueue(value);
                        pump();
                    },
                    (error) => controller.error(error)
                );
            };
            pump();
        },
        cancel(reason) {
            return reader.cancel(reason);
        }
    });
}

async function readBodyWithLimit(response, limit) {
    if (!response.body) {
        return { bytes: new Uint8Array(0), tooLarge: false };
    }
    const reader = response.body.getReader();
    const chunks = [];
    let totalLength = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) {
            return { bytes: concatChunks(chunks, totalLength), tooLarge: false };
        }
        if (!value || value.byteLength === 0) {
            continue;
        }
        chunks.push(value);
        totalLength += value.byteLength;
        if (totalLength > limit) {
            return {
                body: streamWithPrefix(chunks, reader),
                tooLarge: true
            };
        }
    }
}

function stripMetaContentSecurityPolicy(html) {
    return String(html).replace(/<meta\b[^>]*\bhttp-equiv\s*=\s*(["']?)content-security-policy(?:-report-only)?\1[^>]*>/gi, "");
}

function injectHtml(html, injectedScript) {
    const patterns = [/<head\b[^>]*>/i, /<html\b[^>]*>/i, /<body\b[^>]*>/i];
    for (const pattern of patterns) {
        if (pattern.test(html)) {
            return html.replace(pattern, (tag) => tag + injectedScript);
        }
    }
    return html.replace(/<\/[a-zA-Z0-9]+>/, (tag) => tag + injectedScript);
}

async function buildProxyResponse(
    { proxyResponse: proxyResponse, newResHeaders: newResHeaders, req: req, oversizedHeaders: oversizedHeaders },
    config,
    decompressFn = decompressBody
) {
    let activeConfig = config || getConfig();
    let proxyUrlPrefix = proxyUrlPrefixFor(activeConfig);
    let proxyRealProtocol = req.proxy_real_protocol;
    let proxyRealHost = req.proxy_real_host;
    let injectedScript =
        "<script>\n  if (!window.siteproxy_injected_flag) {\n    var proxy_url_prefix = '" +
        proxyUrlPrefix +
        "';\n    var proxy_real_protocol = '" +
        proxyRealProtocol +
        "';\n    var proxy_real_host = '" +
        proxyRealHost +
        "';\n    var config_proxy_url = '" +
        activeConfig.proxy_url +
        "';\n    var config_token_prefix = '" +
        activeConfig.token_prefix +
        "';\n    function proxyRewrite(url) {\n      if (typeof url !== \"string\") return url;\n      if (url.startsWith(proxy_url_prefix)) return url;\n      if (url.startsWith(\"http://\") || url.startsWith(\"https://\")) {\n        var protocol = url.split(\"://\")[0];\n        var rest = url.substring(protocol.length + 3);\n        return proxy_url_prefix + protocol + \"/\" + rest;\n      }\n      if (url.startsWith(\"//\")) {\n        return proxy_url_prefix + \"https/\" + url.substring(2);\n      }\n      if (url.startsWith(\"/\")) {\n        return proxy_url_prefix + proxy_real_protocol + \"/\" + proxy_real_host + url;\n      }\n      // relative path without leading slash\n      return proxy_url_prefix + proxy_real_protocol + \"/\" + proxy_real_host + \"/\" + url;\n    }\n    window.___location = (function() {\n      var target = window.location;\n      return {\n        get href() { return target.href; },\n        set href(v) { target.href = proxyRewrite(v); },\n        replace(v) { target.replace(proxyRewrite(v)); },\n        assign(v) { target.assign(proxyRewrite(v)); },\n        reload: target.reload.bind(target)\n      };\n    })();\n    var originalReplaceState = window.history.replaceState;\n    var originalPushState = window.history.pushState;\n    window.history.___replaceState = function(state, title, url) {\n      var rewritten = url !== undefined ? proxyRewrite(url) : url;\n      return originalReplaceState.call(this, state, title, rewritten);\n    };\n    window.history.___pushState = function(state, title, url) {\n      var rewritten = url !== undefined ? proxyRewrite(url) : url;\n      return originalPushState.call(this, state, title, rewritten);\n    };\n  } else {\n    proxy_url_prefix = '" +
        proxyUrlPrefix +
        "';\n    proxy_real_protocol = '" +
        proxyRealProtocol +
        "';\n    proxy_real_host = '" +
        proxyRealHost +
        "';\n    config_proxy_url = '" +
        activeConfig.proxy_url +
        "';\n    config_token_prefix = '" +
        activeConfig.token_prefix +
        "';\n    window.siteproxy_injected_flag = false; // reset flag to allow script re-execution\n    if (window.proxy_worker_registration && window.proxy_worker_registration.active) {\n      window.proxy_worker_registration.active.postMessage({\n        type: 'PROXY_CUR_LOCATION',\n        data: { protocol: proxy_real_protocol, host: proxy_real_host }\n      });\n    }\n  }\n</script><script src=\"/siteproxy-response-injected.js?v=" + runtimeAssets.clientScriptVersion + "\"></script>";
    let tokenPrefix = activeConfig.token_prefix;
    const responseDest = (req.raw.headers.get("sec-fetch-dest") || "").toLowerCase();
    const responseContentType = (proxyResponse.headers.get("content-type") || "").toLowerCase();
    const isDocumentResponse =
        responseDest === "document" ||
        responseDest === "iframe" ||
        responseDest === "frame" ||
        (!responseDest && responseContentType.includes("text/html"));
    if (isDocumentResponse && req.proxy_real_protocol && req.proxy_real_host) {
        newResHeaders.append(
            "set-cookie",
            "proxy_real_protocol=" + req.proxy_real_protocol + "; Path=/; HttpOnly; SameSite=Lax"
        );
        newResHeaders.append(
            "set-cookie",
            "proxy_real_host=" + req.proxy_real_host + "; Path=/; HttpOnly; SameSite=Lax"
        );
    }
    if (NULL_BODY_STATUSES.has(proxyResponse.status)) {
        newResHeaders.delete("content-length");
        newResHeaders.delete("content-encoding");
        newResHeaders.delete("transfer-encoding");
        return new Response(null, {
            status: proxyResponse.status,
            headers: newResHeaders
        });
    }
    rewriteRedirectLocation(
        proxyResponse,
        newResHeaders,
        proxyUrlPrefix,
        proxyRealProtocol,
        proxyRealHost,
        tokenPrefix
    );
    const contentDisposition = proxyResponse.headers.get("content-disposition") || "";
    const isDownload = /^\s*attachment\b/i.test(contentDisposition);
    const isRange = req.method === "HEAD" || proxyResponse.status === 206 || req.raw.headers.has("range");
    if (isDownload || isRange) {
        return new Response(req.method === "HEAD" ? null : proxyResponse.body, {
            status: proxyResponse.status,
            statusText: proxyResponse.statusText,
            headers: newResHeaders
        });
    }
    let body = await rewriteResponseBody(
        proxyResponse,
        newResHeaders,
        injectedScript,
        req,
        activeConfig,
        decompressFn
    );
    if ([301, 302, 303, 307, 308].includes(proxyResponse.status)) {
        body = undefined;
        newResHeaders.delete("content-length");
        newResHeaders.delete("content-encoding");
        newResHeaders.delete("transfer-encoding");
    }
    if (oversizedHeaders && Object.keys(oversizedHeaders).length > 0 && body !== undefined) {
        let bodyBytes;
        if (body instanceof Uint8Array || body instanceof ArrayBuffer) {
            bodyBytes = body;
        } else if (body && typeof body.getReader == "function") {
            let reader = body.getReader();
            let chunks = [];
            let totalLength = 0;
            let readResult = await reader.read();
            while (!readResult.done) {
                chunks.push(readResult.value);
                totalLength += readResult.value.byteLength;
                readResult = await reader.read();
            }
            bodyBytes = new Uint8Array(totalLength);
            let offset = 0;
            for (let chunk of chunks) {
                bodyBytes.set(chunk, offset);
                offset += chunk.byteLength;
            }
        } else if (typeof body == "string") {
            bodyBytes = UTF8_ENCODER.encode(body);
        } else {
            bodyBytes = new Uint8Array(0);
        }
        let contentEncoding = newResHeaders.get("content-encoding");
        if (contentEncoding && bodyBytes.byteLength > 0) {
            try {
                bodyBytes = await decompressFn(bodyBytes, contentEncoding);
                if (bodyBytes && !(bodyBytes instanceof Uint8Array)) {
                    bodyBytes = new Uint8Array(bodyBytes);
                }
            } catch (error) {
                console.error("Failed to decompress for oversized-header smuggling:", error);
            }
        }
        if (!(bodyBytes instanceof Uint8Array)) {
            bodyBytes = new Uint8Array(bodyBytes || 0);
        }
        body = encodeOversizedHeadersBody(bodyBytes, oversizedHeaders);
        newResHeaders.delete("content-encoding");
        newResHeaders.set("content-length", String(body.byteLength));
        newResHeaders.set("x-siteproxy-body-headers", "1");
    }
    return new Response(body, {
        status: proxyResponse.status,
        headers: newResHeaders
    });
}
// Rewrite a redirect Location so the browser stays inside the proxy prefix.
function rewriteRedirectLocation(
    response,
    headers,
    proxyUrlPrefix,
    proxyRealProtocol,
    proxyRealHost,
    tokenPrefix = ""
) {
    if ([301, 302, 303, 307, 308].includes(response.status)) {
        let location = response.headers.get("location");
        if (location) {
            let rewrittenLocation = rewriteLocation({
                location_value: location,
                proxy_url_prefix: proxyUrlPrefix,
                proxy_real_protocol: proxyRealProtocol,
                proxy_real_host: proxyRealHost,
                token_prefix: tokenPrefix
            });
            headers.set("Location", rewrittenLocation);
        }
    }
}
// Decode, rewrite, and re-encode an upstream body. Only HTML/JS/CSS below 500
// status is buffered and modified; other responses are streamed through.
async function rewriteResponseBody(
    proxyResponse,
    newResHeaders,
    injectedScript,
    req,
    config,
    decompressFn
) {
    let activeConfig = config || getConfig();
    let proxyUrlPrefix = proxyUrlPrefixFor(activeConfig);
    let proxyRealProtocol = req.proxy_real_protocol;
    let proxyRealHost = req.proxy_real_host;
    let contentEncoding = proxyResponse.headers.get("content-encoding");
    let contentType = proxyResponse.headers.get("content-type") || "";
    let mediaTypes = parseMediaTypes(contentType);
    // Duplicate or combined Content-Type values are malformed, but do occur.
    // Never treat a response as markup or script when any advertised type is
    // JSON; prepending JavaScript would corrupt data consumed by JSON.parse().
    let isJson = mediaTypes.some(isJsonMediaType);
    let isHtml = !isJson && mediaTypes.some((type) => type === "text/html" || type === "application/xhtml+xml");
    let isJavaScript =
        !isJson &&
        mediaTypes.some((type) =>
            /^(?:application|text)\/(?:x-)?(?:javascript|ecmascript)$/.test(type)
        );
    let isCss = !isJson && mediaTypes.includes("text/css");
    let targetUrl = req.proxy_target_url || proxyResponse.url;
    let targetPath = "";
    try {
        targetPath = new URL(targetUrl).pathname;
    } catch {
        // Fall back to the response URL or MIME type below.
    }
    let manifestKind = isHlsManifest(contentType, targetPath)
        ? "hls"
        : isDashManifest(contentType, targetPath)
          ? "dash"
          : "";
    let shouldRewrite = (manifestKind && req.method === "GET" && proxyResponse.status === 200) || isHtml || isJavaScript || isCss;
    if (!shouldRewrite || proxyResponse.status >= 500) {
        return proxyResponse.body;
    }

    const limit = manifestKind ? MAX_MANIFEST_BYTES : MAX_REWRITE_BODY_BYTES;
    const bodyResult = await readBodyWithLimit(proxyResponse, limit);
    if (bodyResult.tooLarge) {
        return bodyResult.body;
    }
    const originalBytes = bodyResult.bytes;
    let decodedBytes = originalBytes;
    if (contentEncoding) {
        try {
            decodedBytes = new Uint8Array(await decompressFn(originalBytes, contentEncoding));
        } catch (error) {
            console.error("Unable to decompress response body; passing it through:", error);
            return originalBytes;
        }
    }
    if (decodedBytes.byteLength > limit) {
        return originalBytes;
    }

    let decodedBody;
    if (manifestKind) {
        decodedBody = new TextDecoder("utf-8").decode(decodedBytes);
        let manifestBase = targetUrl;
        try {
            manifestBase = new URL(targetUrl).href;
        } catch {
            // Keep the original target string for relative URL resolution.
        }
        decodedBody =
            manifestKind === "hls"
                ? rewriteHlsManifest(decodedBody, manifestBase, proxyUrlPrefix)
                : rewriteDashManifest(decodedBody, manifestBase, proxyUrlPrefix);
    } else {
        const metaCharsetText = LATIN1_DECODER.decode(decodedBytes);
        const metaCharsetMatch = isHtml
            ? metaCharsetText.match(/<meta\s+[^>]*charset\s*=\s*["']?([0-9a-zA-Z\-]+)["']?[^>]*>/i)
            : null;
        const headerCharsetMatch = contentType.match(/charset\s*=\s*([^;]+)/i);
        const charset = (metaCharsetMatch?.[1] || headerCharsetMatch?.[1] || "utf-8").toLowerCase();

        // Workers cannot re-encode legacy charsets. HTML goes through
        // HTMLRewriter, which keeps the bytes it does not touch; scripts and
        // stylesheets in such charsets keep their original bytes.
        if (!isUtf8Charset(charset)) {
            if (!isHtml || !canRewriteLegacyHtml(charset)) {
                return originalBytes;
            }
            newResHeaders.delete("content-encoding");
            newResHeaders.delete("content-length");
            newResHeaders.delete("transfer-encoding");
            newResHeaders.delete("etag");
            newResHeaders.delete("content-md5");
            newResHeaders.delete("digest");
            return rewriteLegacyHtml(decodedBytes, {
                charset,
                baseUrl: targetUrl,
                proxyUrlPrefix,
                tokenPrefix: activeConfig.token_prefix,
                injectedScript
            });
        }
        decodedBody = UTF8_DECODER.decode(decodedBytes);
        if (isHtml) {
            decodedBody = stripMetaContentSecurityPolicy(decodedBody);
        }
        if (isJavaScript) {
            decodedBody = rewriteWindowLocation(decodedBody);
        }
        decodedBody = rewriteInlineScript({
            body: decodedBody,
            proxy_real_host: proxyRealHost,
            proxy_real_protocol: proxyRealProtocol,
            proxy_url_prefix: proxyUrlPrefix,
            base_url: targetUrl,
            token_prefix: activeConfig.token_prefix,
            skipUrlRewrite: isJavaScript,
            skipIdentifierRewrite: isCss
        });
        if (isJavaScript) {
            decodedBody = locationGuardSnippet + decodedBody;
            // A Worker's global scope gets none of the page script's patches.
            const scriptDest = (req.raw.headers.get("sec-fetch-dest") || "").toLowerCase();
            // A Worker gets the same URL with the runtime prepended. That copy is
            // never stored by the browser, so the cached page-script copy stays
            // intact. `Vary: Sec-Fetch-Dest` was used for this before; Chromium's
            // HTTP cache then left script loads pending indefinitely when a page
            // prefetched the script with XHR first (Bing, GitHub).
            if (scriptDest === "worker" || scriptDest === "sharedworker") {
                decodedBody = workerRuntimeFor(activeConfig.token_prefix) + "\n" + decodedBody;
                newResHeaders.set("cache-control", "no-store");
                newResHeaders.delete("last-modified");
                newResHeaders.delete("expires");
                req.workerVariant = true;
            }
        }
        if (isHtml) {
            // Module specifiers are resolved by the loader; an import map routes them.
            const importMaps = rewriteImportMaps(decodedBody, targetUrl, proxyUrlPrefix);
            decodedBody = importMaps.html;
            decodedBody = injectHtml(
                decodedBody,
                (importMaps.found ? "" : proxyImportMapTag(proxyUrlPrefix, targetUrl)) + injectedScript
            );
        }
    }

    const body = UTF8_ENCODER.encode(decodedBody);
    newResHeaders.delete("content-encoding");
    newResHeaders.delete("transfer-encoding");
    newResHeaders.delete("etag");
    newResHeaders.delete("content-md5");
    newResHeaders.delete("digest");
    if (isJavaScript || isCss) {
        // The rewrite depends only on the bytes (see rewrite-cache.mjs), so the
        // upstream's own caching policy still applies to the rewritten copy.
        req.rewrittenAsset = true;
    }
    newResHeaders.set("content-length", String(body.byteLength));
    return body;
}

export { buildProxyResponse };
