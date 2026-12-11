/**
 * WebSocket proxying for the Workers/workerd runtime.
 *
 * Browser WebSockets use the normal target path with a marker query parameter,
 * so the browser sends the proxy's jar cookies with the handshake. The marker and page
 * origin hint are removed before the upstream handshake.
 */

import { getConfig } from "../config.mjs";
import { upstreamCookieHeader } from "../jar/server.mjs";
import { validateTargetUrl, BlockedTargetError } from "../security/target.mjs";

function removeWebSocketParams(search) {
    const pairs = String(search || "")
        .replace(/^\?/, "")
        .split("&")
        .filter(Boolean);
    let pageOrigin = "";
    const kept = [];
    for (const pair of pairs) {
        const [name] = pair.split("=", 1);
        if (name === "__siteproxy_ws") {
            continue;
        }
        if (name === "__siteproxy_page_origin") {
            try {
                pageOrigin = decodeURIComponent(pair.slice(pair.indexOf("=") + 1));
            } catch {
                pageOrigin = "";
            }
            continue;
        }
        kept.push(pair);
    }
    return {
        search: kept.length ? "?" + kept.join("&") : "",
        pageOrigin
    };
}

function normalizePageOrigin(value) {
    if (!value) {
        return "";
    }
    try {
        const origin = new URL(value).origin;
        return origin.startsWith("http://") || origin.startsWith("https://") ? origin : "";
    } catch {
        return "";
    }
}

export async function parseWebSocketTarget(requestUrl, config = getConfig()) {
    const url = requestUrl instanceof URL ? requestUrl : new URL(requestUrl);
    const tokenPrefix = config.token_prefix.endsWith("/") ? config.token_prefix : config.token_prefix + "/";
    if (!url.pathname.startsWith(tokenPrefix)) {
        throw new BlockedTargetError("WebSocket request is outside the configured token prefix");
    }
    const rest = url.pathname.slice(tokenPrefix.length);
    const match = rest.match(/^(https?|wss?)\/([^/]+)(\/.*)?$/i);
    if (!match) {
        throw new BlockedTargetError("Invalid WebSocket target");
    }
    const rawProtocol = match[1].toLowerCase();
    const targetProtocol = rawProtocol === "ws" || rawProtocol === "http" ? "http" : "https";
    const targetHost = match[2];
    const targetPath = match[3] || "/";
    const query = removeWebSocketParams(url.search);
    const targetUrl = new URL(targetProtocol + "://" + targetHost + targetPath + query.search);
    await validateTargetUrl(targetUrl, { proxyUrl: config.proxy_url });
    return {
        targetUrl,
        pageOrigin: normalizePageOrigin(query.pageOrigin)
    };
}

function upstreamHeaders(request, target, protocols) {
    const headers = new Headers();
    for (const name of ["user-agent", "accept-language", "cache-control", "pragma"]) {
        const value = request.headers.get(name);
        if (value) {
            headers.set(name, value);
        }
    }
    headers.set("Origin", target.pageOrigin || target.targetUrl.origin);
    const cookie = upstreamCookieHeader(request.headers.get("cookie") || "", target.targetUrl, {
        pageUrl: target.pageOrigin || target.targetUrl.origin,
        mode: "websocket"
    });
    if (cookie) {
        headers.set("Cookie", cookie);
    }
    if (protocols) {
        headers.set("Sec-WebSocket-Protocol", protocols);
    }
    return headers;
}

function safeClose(socket, code, reason) {
    if (!socket) {
        return;
    }
    try {
        const normalizedCode = Number(code);
        if (normalizedCode === 1000 || (normalizedCode >= 3000 && normalizedCode <= 4999)) {
            socket.close(normalizedCode, String(reason || "").slice(0, 120));
        } else {
            socket.close();
        }
    } catch {
        try {
            socket.close();
        } catch {
            // The other side has already gone away.
        }
    }
}

export async function handleWorkerWebSocket(request, { proxyUrl, tokenPrefix } = {}) {
    const config = {
        ...getConfig(),
        proxy_url: proxyUrl || getConfig().proxy_url,
        token_prefix: tokenPrefix || getConfig().token_prefix
    };
    let target;
    try {
        target = await parseWebSocketTarget(new URL(request.url), config);
    } catch (error) {
        return new Response(error.message, { status: error.status || 400 });
    }
    if (typeof WebSocketPair === "undefined") {
        return new Response("WebSocket is not supported by this runtime", { status: 501 });
    }

    const protocols = request.headers.get("Sec-WebSocket-Protocol") || "";
    const headers = upstreamHeaders(request, target, protocols);
    headers.set("Upgrade", "websocket");
    headers.set("Connection", "Upgrade");
    let upstream;
    try {
        upstream = await fetch(target.targetUrl.href, { headers });
    } catch (error) {
        return new Response("WebSocket upstream unreachable: " + error.message, { status: 502 });
    }
    if (!upstream.webSocket) {
        return new Response("WebSocket upstream refused the connection (HTTP " + upstream.status + ")", {
            status: upstream.status >= 400 ? upstream.status : 502
        });
    }

    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    upstream.webSocket.accept();
    server.addEventListener("message", (event) => {
        try {
            upstream.webSocket.send(event.data);
        } catch {
            safeClose(upstream.webSocket, 1011, "downstream send failed");
        }
    });
    upstream.webSocket.addEventListener("message", (event) => {
        try {
            server.send(event.data);
        } catch {
            safeClose(server, 1011, "upstream send failed");
        }
    });
    server.addEventListener("close", (event) => safeClose(upstream.webSocket, event.code, event.reason));
    upstream.webSocket.addEventListener("close", (event) => safeClose(server, event.code, event.reason));
    server.addEventListener("error", () => safeClose(upstream.webSocket, 1011, "downstream error"));
    upstream.webSocket.addEventListener("error", () => safeClose(server, 1011, "upstream error"));

    const acceptedProtocol = upstream.headers.get("Sec-WebSocket-Protocol");
    return new Response(null, {
        status: 101,
        webSocket: client,
        headers: acceptedProtocol ? { "Sec-WebSocket-Protocol": acceptedProtocol } : undefined
    });
}
