import assert from "node:assert/strict";
import test from "node:test";

import { applyWorkerEnv } from "../src/config.mjs";
import { proxyRequestMiddleware } from "../src/proxy/request.mjs";
import { targetFromProxyReferer } from "../src/proxy/referer.mjs";
import { b64uEnc, jarCookieName } from "../src/jar/core.mjs";

const tokenPrefix = "/default/";
const proxyPrefix = "https://proxy.example/default/";

test("proxy Referers recover the target host without consuming the query", () => {
    for (const query of ["?uwu", "?foo=bar", "?a=1&b=2", "?x=%2Fencoded#hash"]) {
        assert.deepEqual(
            targetFromProxyReferer(proxyPrefix + "https/vuejs.org" + query, proxyPrefix),
            { protocol: "https", host: "vuejs.org" }
        );
    }
});

test("root subresources use the Referer target and preserve their own query", async () => {
    const upstreamRequests = [];
    for (const refererQuery of ["?uwu", "?foo=bar", "?a=1&b=2"]) {
        const request = new Request(
            "https://proxy.example/assets/index.js?v=123",
            {
                headers: {
                    Referer: proxyPrefix + "https/vuejs.org" + refererQuery
                }
            }
        );
        applyWorkerEnv({ token_prefix: tokenPrefix }, request.url);
        const context = {
            req: {
                url: request.url,
                raw: request,
                method: request.method,
                extractedUrl: request.url,
                header(name) {
                    return request.headers.get(name);
                }
            }
        };
        await proxyRequestMiddleware(
            context,
            async () => {},
            {
                fetch: async (url) => {
                    upstreamRequests.push(url);
                    return new Response("asset", {
                        headers: { "Content-Type": "application/javascript" }
                    });
                },
                responseModification: async () => new Response("asset")
            }
        );
    }

    assert.deepEqual(upstreamRequests, [
        "https://vuejs.org/assets/index.js?v=123",
        "https://vuejs.org/assets/index.js?v=123",
        "https://vuejs.org/assets/index.js?v=123"
    ]);
});

function middlewareContext(request) {
    return {
        req: {
            url: request.url,
            raw: request,
            method: request.method,
            extractedUrl: request.url,
            arrayBuffer() {
                return request.arrayBuffer();
            },
            header(name) {
                return request.headers.get(name);
            }
        }
    };
}

test("only the target's jar cookies are forwarded upstream", async () => {
    const jarLine = (name, value) =>
        jarCookieName("s", "example.com", "/", name) + "=" + b64uEnc(JSON.stringify([value, 0, 1, 0, 1]));
    const cookie = [
        jarLine("session", "x".repeat(2000)),
        jarCookieName("s", "other.test", "/", "foreign") + "=" + b64uEnc(JSON.stringify(["no", 0, 1, 1, 1])),
        "proxy_real_host=example.com",
        "browser_only=1"
    ].join("; ");
    const request = new Request("https://proxy.example/default/https/example.com/", { headers: { Cookie: cookie } });
    applyWorkerEnv({ token_prefix: tokenPrefix }, request.url);
    let forwardedCookie = null;
    const context = middlewareContext(request);
    await proxyRequestMiddleware(context, async () => {}, {
        fetch: async (_url, init) => {
            forwardedCookie = init.headers.get("cookie");
            return new Response("ok");
        },
        responseModification: async () => new Response("ok")
    });
    assert.equal(forwardedCookie, "session=" + "x".repeat(2000));
    assert.equal(context.res.status, 200);
});

test("upstream Set-Cookie keeps its lifetime and lands in the jar", async () => {
    const request = new Request("https://proxy.example/default/https/www.example.com/login", { method: "POST", body: "a=1" });
    applyWorkerEnv({ token_prefix: tokenPrefix }, request.url);
    let responseHeaders = null;
    await proxyRequestMiddleware(middlewareContext(request), async () => {}, {
        fetch: async () =>
            new Response("ok", {
                headers: [
                    ["Set-Cookie", "sid=abc; Path=/; Domain=.example.com; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax"],
                    ["Set-Cookie", "pref=dark; Path=/app"]
                ]
            }),
        responseModification: async ({ newResHeaders }) => {
            responseHeaders = newResHeaders;
            return new Response("ok");
        }
    });
    const lines = responseHeaders.getSetCookie();
    const sid = lines.find((l) => l.startsWith(jarCookieName("h", "example.com", "/", "sid") + "="));
    assert.ok(sid, lines.join("\n"));
    assert.match(sid, /Max-Age=259(19|20)\d\d/);
    assert.match(sid, /HttpOnly/);
    assert.match(sid, /Path=\//);
    const pref = lines.find((l) => l.startsWith(jarCookieName("s", "www.example.com", "/app", "pref") + "="));
    assert.ok(pref);
    assert.doesNotMatch(pref, /HttpOnly|Max-Age/);
    assert.ok(lines.every((l) => l.startsWith("__pxj_")));
});

test("Cloudflare RUM reports are acknowledged without reaching the upstream", async () => {
    const request = new Request(
        "https://proxy.example/default/https/soundcloud.com/cdn-cgi/rum",
        {
            method: "POST",
            body: "{}"
        }
    );
    applyWorkerEnv({ token_prefix: tokenPrefix }, request.url);
    let fetchCalled = false;
    const context = {
        req: {
            url: request.url,
            raw: request,
            method: request.method,
            extractedUrl: request.url,
            header(name) {
                return request.headers.get(name);
            }
        }
    };
    await proxyRequestMiddleware(
        context,
        async () => {},
        {
            fetch: async () => {
                fetchCalled = true;
                return new Response("unexpected");
            }
        }
    );
    assert.equal(fetchCalled, false);
    assert.equal(context.res.status, 204);
    assert.equal(await context.res.text(), "");
});

test("cross-origin subresources preserve the page Origin", async () => {
    const request = new Request(
        "https://proxy.example/default/https/cdn.example/playlist.m3u8",
        {
            headers: {
                Origin: "https://proxy.example",
                Referer:
                    "https://proxy.example/default/https/www.twitch.tv/example-channel"
            }
        }
    );
    applyWorkerEnv({ token_prefix: tokenPrefix }, request.url);
    let forwardedHeaders;
    const context = {
        req: {
            url: request.url,
            raw: request,
            method: request.method,
            extractedUrl: request.url,
            arrayBuffer() {
                return request.arrayBuffer();
            },
            header(name) {
                return request.headers.get(name);
            }
        }
    };
    await proxyRequestMiddleware(
        context,
        async () => {},
        {
            fetch: async (_url, init) => {
                forwardedHeaders = init.headers;
                return new Response("#EXTM3U\n", {
                    headers: {
                        "Content-Type": "application/vnd.apple.mpegurl"
                    }
                });
            },
            responseModification: async () => new Response("#EXTM3U\n")
        }
    );
    assert.equal(forwardedHeaders.get("origin"), "https://www.twitch.tv");
    assert.equal(
        forwardedHeaders.get("referer"),
        "https://www.twitch.tv/example-channel"
    );
});

test("anonymous scripts are cache candidates, personalised ones are not", async () => {
    const { isCacheableRequest } = await import("../src/proxy/rewrite-cache.mjs");
    const h = (o) => new Headers(o);
    assert.equal(isCacheableRequest("GET", h({ "sec-fetch-dest": "script" }), "https://x.test/a"), true);
    assert.equal(isCacheableRequest("GET", h({}), "https://x.test/app.mjs?v=1"), true);
    assert.equal(isCacheableRequest("GET", h({ "sec-fetch-dest": "script", cookie: "a=1" }), "https://x.test/a.js"), false);
    assert.equal(isCacheableRequest("GET", h({ authorization: "Bearer x" }), "https://x.test/a.js"), false);
    assert.equal(isCacheableRequest("POST", h({ "sec-fetch-dest": "script" }), "https://x.test/a.js"), false);
    assert.equal(isCacheableRequest("GET", h({ "sec-fetch-dest": "document" }), "https://x.test/"), false);
});
