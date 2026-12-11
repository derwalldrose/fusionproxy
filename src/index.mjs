/**
 * Cloudflare Workers application entry point.
 */

import { Hono } from "hono";
import { applyWorkerEnv, getConfig } from "./config.mjs";
import { clientScriptSource, clientScriptVersion, workerRuntimeSource } from "./embedded/index.mjs";
import { runtimeAssets, workerRuntimeFor } from "./runtime-assets.mjs";
import { serveHomePage } from "./routes/home.mjs";
import { redirectDirectNavigation } from "./routes/direct.mjs";
import { serveServiceWorker } from "./routes/service-worker.mjs";
import { serveUnregister } from "./routes/unregister.mjs";
import { normalizeProxyRequest } from "./proxy/normalize.mjs";
import { proxyRequestMiddleware } from "./proxy/request.mjs";
import { applyOwnPageHeaders, isSiteProxyOwnPath, sanitizeResponseHeaders } from "./proxy/headers.mjs";
import { handleWorkerWebSocket } from "./proxy/websocket.mjs";
import { passwordGate } from "./security/gate.mjs";

runtimeAssets.clientScriptVersion = clientScriptVersion;
runtimeAssets.workerRuntimeSource = workerRuntimeSource;

const honoApp = new Hono();

// 1. Attach a correlation ID before any request-specific work.
honoApp.use("*", async (context, next) => {
    const requestId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : Date.now().toString(36) + Math.random().toString(36).slice(2);
    context.set("requestId", requestId);
    context.req.requestId = requestId;
    context.header("X-SiteProxy-Request-Id", requestId);
    await next();
});

// 2. Reject requests when token_prefix is not configured.
honoApp.use("*", async (context, next) => {
    if (getConfig().token_configured === false) {
        return context.text("Configuration error: token_prefix is not configured", 503);
    }
    await next();
});

// 3. Browser client script is served before proxy URL normalization.
honoApp.use("*", async (context, next) => {
    if (context.req.path.endsWith("siteproxy-response-injected.js")) {
        const current = context.req.query("v") === clientScriptVersion;
        return context.text(clientScriptSource, 200, {
            "Content-Type": "application/javascript",
            "Cache-Control": current ? "public, max-age=31536000, immutable" : "no-cache"
        });
    }
    await next();
});

// 3b. Worker runtime for blob: Workers (see assets/worker-runtime.js); the page
//     script loads it first inside the wrapper it builds around the blob.
honoApp.use("*", async (context, next) => {
    const tokenPrefix = getConfig().token_prefix;
    const token = tokenPrefix.endsWith("/") ? tokenPrefix : tokenPrefix + "/";
    if (context.req.path === token + "__px/worker-rt.js") {
        let base = context.req.query("base") || "";
        try {
            base = /^https?:$/.test(new URL(base).protocol) ? new URL(base).href : "";
        } catch {
            base = "";
        }
        return context.text(workerRuntimeFor(token, base), 200, {
            "Content-Type": "application/javascript",
            "Cache-Control": "no-cache"
        });
    }
    await next();
});

// 4. Strip target policies and transport hints that would otherwise act on the
//    proxy origin. SiteProxy's own pages receive a small restrictive policy.
honoApp.use("*", async (context, next) => {
    await next();
    sanitizeResponseHeaders(context.res.headers);
    if (isSiteProxyOwnPath(context.req.path, getConfig())) {
        applyOwnPageHeaders(context.res.headers);
    }
});

// 5. Proxy pipeline.
honoApp.use("*", serveHomePage);
honoApp.use("*", serveServiceWorker);
honoApp.use("*", serveUnregister);
honoApp.use("*", normalizeProxyRequest);
honoApp.use("*", redirectDirectNavigation);
honoApp.use("*", proxyRequestMiddleware);

honoApp.onError((error, context) => {
    console.error(
        "Error in middleware for " + context.req.url + " (request " + context.get("requestId") + "):",
        error
    );
    return context.text("Internal Server Error (request " + context.get("requestId") + ")", 500);
});

const workerEntry = {
    async fetch(request, env, executionCtx) {
        const config = applyWorkerEnv(env, request.url);
        if (!config.token_configured) {
            return new Response("Configuration error: token_prefix is not configured", { status: 503 });
        }
        // Optional PASSWORD secret: every request, WebSockets included, needs the session cookie.
        const gated = await passwordGate(request, {
            password: config.password,
            tokenPrefix: config.token_prefix,
            proxyUrl: config.proxy_url
        });
        if (gated) {
            return gated;
        }
        if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
            return handleWorkerWebSocket(request, {
                proxyUrl: getConfig().proxy_url,
                tokenPrefix: env.token_prefix
            });
        }
        return honoApp.fetch(request, env, executionCtx);
    }
};

export { honoApp };
export default workerEntry;
