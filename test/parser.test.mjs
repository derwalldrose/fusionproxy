import assert from "node:assert/strict";
import test from "node:test";
import { parseProtocolHost } from "../src/proxy/cookies.mjs";
import { applyWorkerEnv } from "../src/config.mjs";
import { normalizeProxyRequest } from "../src/proxy/normalize.mjs";

test("parseProtocolHost accepts the canonical segment format", () => {
    assert.deepEqual(parseProtocolHost("https/example.com/path"), {
        protocol: "https",
        host: "example.com"
    });
    assert.deepEqual(parseProtocolHost("http/127.0.0.1:8080/path"), {
        protocol: "http",
        host: "127.0.0.1:8080"
    });
});

test("parseProtocolHost rejects malformed protocol separators", () => {
    assert.deepEqual(parseProtocolHost("https://example.com/path"), {
        protocol: undefined,
        host: undefined
    });
    assert.deepEqual(parseProtocolHost("https:/example.com/path"), {
        protocol: undefined,
        host: undefined
    });
});

test("a bare root path is recovered without creating a double slash", async () => {
    const request = new Request("http://localhost:5006/", {
        headers: {
            Cookie: "proxy_real_protocol=https; proxy_real_host=example.com"
        }
    });
    applyWorkerEnv({ token_prefix: "/default/" }, request.url);
    const context = {
        req: {
            url: request.url,
            raw: request,
            extractedUrl: request.url
        },
        redirect: () => {
            throw new Error("unexpected redirect");
        }
    };
    await normalizeProxyRequest(context, async () => {});
    assert.equal(context.req.extractedUrl, "http://localhost:5006/default/https/example.com/");
});

test("root subresources are recovered from a Referer with any query", async () => {
    for (const query of ["?uwu", "?foo=bar", "?a=1&b=2", "?x=%2Fencoded#hash"]) {
        const request = new Request("http://localhost:5006/assets/index.js?v=123", {
            headers: {
                Referer:
                    "http://localhost:5006/default/https/example.com" + query
            }
        });
        applyWorkerEnv({ token_prefix: "/default/" }, request.url);
        const context = {
            req: {
                url: request.url,
                raw: request,
                extractedUrl: request.url
            },
            redirect: () => {
                throw new Error("unexpected redirect");
            }
        };
        await normalizeProxyRequest(context, async () => {});
        assert.equal(
            context.req.extractedUrl,
            "http://localhost:5006/default/https/example.com/assets/index.js?v=123"
        );
    }
});

test("target roots are canonicalized without dropping their query", async () => {
    for (const query of ["?uwu", "?foo=bar", "?a=1&b=2", "?x=%2Fencoded"]) {
        const request = new Request(
            "http://localhost:5006/default/https/example.com" + query
        );
        applyWorkerEnv({ token_prefix: "/default/" }, request.url);
        let redirectedTo = "";
        const context = {
            req: {
                url: request.url,
                raw: request,
                extractedUrl: request.url
            },
            redirect(url) {
                redirectedTo = url;
                return new Response(null, { status: 302 });
            }
        };
        await normalizeProxyRequest(context, async () => {});
        assert.equal(
            redirectedTo,
            "http://localhost:5006/default/https/example.com/" + query
        );
    }
});
